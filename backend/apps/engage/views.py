from decimal import Decimal

from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone
from rest_framework import exceptions, permissions, serializers
from rest_framework.decorators import action, api_view, permission_classes, throttle_classes
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from apps.core.audit import notify, record
from apps.core.models import SyncReceipt
from apps.core.permissions import OrgScopedViewSet, has_capability, require
from apps.core.serializers import OrgSerializer
from apps.decisions.models import Candidate
from apps.evidence.models import EvidenceFile

from .models import (Certificate, Club, ClubMembership, Contribution, Event, EventAttendance, LearningModule, Mission, QuizAttempt,
                     StudentProposal)


def supervises(membership, club):
    return has_capability(membership, "engage.supervise") and (club is None or club.supervisor_id in (None, membership.user_id)
                                                              or "admin" in membership.roles or "sustainability_officer" in membership.roles)


class ClubSerializer(OrgSerializer):
    supervisor_name = serializers.CharField(source="supervisor.display_name", default=None, read_only=True)
    member_count = serializers.IntegerField(source="memberships.count", read_only=True)
    my_role = serializers.SerializerMethodField()
    team_impact = serializers.SerializerMethodField()

    class Meta:
        model = Club
        fields = "__all__"

    def get_my_role(self, obj):
        m = obj.memberships.filter(user=self.context["request"].user).first()
        return m.role if m else None

    def get_team_impact(self, obj):
        verified = obj.contributions.filter(status="verified")
        return {"verified_contributions": verified.count(), "verified_hours": float(verified.aggregate(s=Sum("verified_hours"))["s"] or 0)}


class ClubViewSet(OrgScopedViewSet):
    queryset = Club.objects.all()
    serializer_class = ClubSerializer
    capabilities = {"read": None, "write": "engage.supervise", "join": "engage.participate", "leave": None, "members": None, "set_role": "engage.supervise"}

    def scope_queryset(self, qs):
        return qs

    @action(detail=True, methods=["post"])
    def join(self, request, pk=None):
        club = self.get_object()
        if not club.open_to_join and not supervises(self.membership, club):
            raise exceptions.PermissionDenied("Ask the supervising teacher to add you.")
        ClubMembership.objects.get_or_create(club=club, user=request.user)
        record(request, "club.join", club)
        return Response(self.get_serializer(club).data)

    @action(detail=True, methods=["post"])
    def leave(self, request, pk=None):
        club = self.get_object()
        ClubMembership.objects.filter(club=club, user=request.user).delete()
        return Response(self.get_serializer(club).data)

    @action(detail=True, methods=["get"])
    def members(self, request, pk=None):
        club = self.get_object()
        is_member = club.memberships.filter(user=request.user).exists()
        if not (is_member or supervises(self.membership, club)):
            raise exceptions.PermissionDenied()
        # Members see first names only; no contact details are exposed.
        return Response([{"id": m.user_id, "name": m.user.display_name.split(" ")[0] if not supervises(self.membership, club) else m.user.display_name,
                          "role": m.role} for m in club.memberships.select_related("user")])

    @action(detail=True, methods=["post"])
    def set_role(self, request, pk=None):
        club = self.get_object()
        if not supervises(self.membership, club):
            raise exceptions.PermissionDenied()
        cm = club.memberships.filter(user_id=request.data.get("user")).first()
        if cm is None:
            raise exceptions.NotFound()
        cm.role = "lead" if request.data.get("role") == "lead" else "member"
        cm.save()
        return Response({"ok": True})


class MissionSerializer(OrgSerializer):
    club_name = serializers.CharField(source="club.name", default=None, read_only=True)
    my_status = serializers.SerializerMethodField()

    class Meta:
        model = Mission
        fields = "__all__"

    def get_my_status(self, obj):
        c = obj.contributions.filter(created_by=self.context["request"].user).order_by("-created_at").first()
        return c.status if c else None


class MissionViewSet(OrgScopedViewSet):
    queryset = Mission.objects.all()
    serializer_class = MissionSerializer
    site_field = None
    capabilities = {"read": None, "write": "engage.supervise"}

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("active") == "1":
            qs = qs.filter(active=True)
        return qs


class ContributionSerializer(OrgSerializer):
    student_name = serializers.CharField(source="created_by.display_name", read_only=True)
    mission_title = serializers.CharField(source="mission.title", default=None, read_only=True)
    evidence_ids = serializers.PrimaryKeyRelatedField(source="evidence", many=True, read_only=True)

    class Meta:
        model = Contribution
        fields = "__all__"
        read_only_fields = ["status", "verified_hours", "verified_by", "verified_at", "note", "evidence"]

    def validate_hours(self, v):
        if not (Decimal("0.1") <= v <= Decimal("24")):
            raise serializers.ValidationError("Record between 0.1 and 24 hours per contribution.")
        return v


class ContributionViewSet(OrgScopedViewSet):
    queryset = Contribution.objects.all()
    serializer_class = ContributionSerializer
    site_field = None
    capabilities = {"read": None, "create": "engage.participate", "update": "engage.participate", "partial_update": "engage.participate",
                    "destroy": "engage.participate", "review": "engage.supervise"}

    def get_queryset(self):
        qs = super().get_queryset().select_related("created_by", "mission")
        if not has_capability(self.membership, "engage.supervise"):
            qs = qs.filter(created_by=self.request.user)
        p = self.request.query_params
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        if p.get("club"):
            qs = qs.filter(club=p["club"])
        return qs.order_by("-created_at")

    def perform_create(self, serializer):
        data = getattr(self, "payload_override", None) or self.request.data
        cu = data.get("client_uuid")
        if cu and SyncReceipt.objects.filter(organization=self.org, client_uuid=cu).exists():
            serializer.instance = Contribution.objects.get(organization=self.org, client_uuid=cu)
            return
        mission = serializer.validated_data.get("mission")
        ev_ids = data.get("evidence") or []
        evidence = list(EvidenceFile.objects.filter(organization=self.org, pk__in=ev_ids, created_by=self.request.user))
        if mission and mission.evidence_required in ("photo", "document") and not evidence:
            raise exceptions.ValidationError({"evidence": "This mission needs a photo or document as evidence."})
        obj = serializer.save(organization=self.org, created_by=self.request.user, club=serializer.validated_data.get("club") or (mission.club if mission else None),
                              impact_unit=serializer.validated_data.get("impact_unit") or (mission.impact_unit if mission else ""))
        obj.evidence.set(evidence)
        if cu:
            SyncReceipt.objects.create(organization=self.org, client_uuid=cu, kind="contribution", object_id=str(obj.pk), user=self.request.user)
        supervisor = obj.club.supervisor if obj.club else None
        if supervisor:
            notify(self.org, [supervisor], "engage.contribution", "A student contribution needs review", link="/engage/review")
        record(self.request, "contribution.create", obj)

    def perform_update(self, serializer):
        if serializer.instance.status not in ("submitted", "changes_requested") or serializer.instance.created_by_id != self.request.user.id:
            raise exceptions.PermissionDenied("Only your own unverified contributions can be edited.")
        serializer.instance.status = "submitted"
        super().perform_update(serializer)

    def perform_destroy(self, instance):
        if instance.status == "verified" or instance.created_by_id != self.request.user.id:
            raise exceptions.PermissionDenied("Verified contributions are part of the record and cannot be deleted.")
        super().perform_destroy(instance)

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        c = self.get_object()
        if c.created_by_id == request.user.id:
            raise exceptions.PermissionDenied("You cannot verify your own contribution.")
        if not supervises(self.membership, c.club):
            raise exceptions.PermissionDenied("Only the supervising teacher can review this contribution.")
        decision = request.data.get("decision")
        note = str(request.data.get("note", "")).strip()
        if decision == "verify":
            hours = Decimal(str(request.data.get("verified_hours", c.hours)))
            if hours > c.hours or hours <= 0:
                raise exceptions.ValidationError({"verified_hours": "Verified hours must be positive and not exceed the claimed hours."})
            c.status, c.verified_hours = "verified", hours
            c.verified_by, c.verified_at = request.user, timezone.now()
        elif decision in ("reject", "changes_requested"):
            if not note:
                raise exceptions.ValidationError({"note": "Give the student constructive feedback."})
            c.status = "rejected" if decision == "reject" else "changes_requested"
        else:
            raise exceptions.ValidationError({"decision": "Choose verify, reject or changes_requested."})
        c.note = note
        c.save()
        notify(self.org, [c.created_by], "engage.reviewed", f"Your contribution was {c.get_status_display().lower()}", note, "/engage")
        record(request, f"contribution.{decision}", c)
        return Response(self.get_serializer(c).data)


class EventSerializer(OrgSerializer):
    registered = serializers.SerializerMethodField()
    registrations = serializers.IntegerField(source="attendance.count", read_only=True)

    class Meta:
        model = Event
        fields = "__all__"

    def get_registered(self, obj):
        return obj.attendance.filter(user=self.context["request"].user).exists()

    def validate(self, attrs):
        if attrs.get("ends_at") and attrs.get("starts_at") and attrs["ends_at"] <= attrs["starts_at"]:
            raise serializers.ValidationError({"ends_at": "The event must end after it starts."})
        return attrs


class EventViewSet(OrgScopedViewSet):
    queryset = Event.objects.all()
    serializer_class = EventSerializer
    capabilities = {"read": None, "write": "engage.supervise", "register": None, "attendance": "engage.supervise"}

    def scope_queryset(self, qs):
        return qs

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def register(self, request, pk=None):
        ev = Event.objects.select_for_update().get(pk=self.get_object().pk)
        if ev.capacity and ev.attendance.count() >= ev.capacity:
            raise exceptions.ValidationError({"detail": "This event is full."})
        EventAttendance.objects.get_or_create(event=ev, user=request.user)
        return Response(self.get_serializer(ev).data)

    @action(detail=True, methods=["get", "post"])
    def attendance(self, request, pk=None):
        ev = self.get_object()
        if request.method == "POST":
            for uid, present in (request.data.get("attendance") or {}).items():
                EventAttendance.objects.filter(event=ev, user_id=uid).update(attended=bool(present))
            record(request, "event.attendance", ev)
        return Response([{"user": a.user_id, "name": a.user.display_name, "attended": a.attended} for a in ev.attendance.select_related("user")])


class ModuleSerializer(OrgSerializer):
    quiz = serializers.SerializerMethodField()
    my_best = serializers.SerializerMethodField()

    class Meta:
        model = LearningModule
        fields = "__all__"

    def get_quiz(self, obj):
        quiz = getattr(obj, "quiz", None)
        if not quiz:
            return None
        # Answers are never sent to the client before an attempt.
        return {"id": quiz.id, "pass_pct": quiz.pass_pct, "questions": [{"q": q["q"], "options": q["options"]} for q in quiz.questions]}

    def get_my_best(self, obj):
        quiz = getattr(obj, "quiz", None)
        if not quiz:
            return None
        best = quiz.attempts.filter(user=self.context["request"].user).order_by("-score_pct").first()
        return best and {"score_pct": best.score_pct, "passed": best.passed}


class ModuleViewSet(OrgScopedViewSet):
    queryset = LearningModule.objects.all()
    serializer_class = ModuleSerializer
    site_field = None
    capabilities = {"read": None, "write": "engage.supervise", "attempt": None}

    def get_queryset(self):
        qs = super().get_queryset()
        if not has_capability(self.membership, "engage.supervise"):
            qs = qs.filter(published=True)
        return qs

    @action(detail=True, methods=["post"])
    def attempt(self, request, pk=None):
        module = self.get_object()
        quiz = getattr(module, "quiz", None)
        if quiz is None:
            raise exceptions.NotFound("This module has no quiz.")
        answers = request.data.get("answers") or []
        if len(answers) != len(quiz.questions):
            raise exceptions.ValidationError({"answers": "Answer every question."})
        correct = [int(a) == q["answer"] if a is not None else False for a, q in zip(answers, quiz.questions)]
        score = round(100 * sum(correct) / len(correct))
        QuizAttempt.objects.create(quiz=quiz, user=request.user, answers=answers, score_pct=score, passed=score >= quiz.pass_pct)
        return Response({"score_pct": score, "passed": score >= quiz.pass_pct,
                         "feedback": [{"correct": c, "answer": q["answer"], "explain": q.get("explain", "")} for c, q in zip(correct, quiz.questions)]})


class ProposalSerializer(OrgSerializer):
    author_name = serializers.CharField(source="created_by.display_name", read_only=True)
    club_name = serializers.CharField(source="club.name", default=None, read_only=True)

    class Meta:
        model = StudentProposal
        fields = "__all__"
        read_only_fields = ["status", "teacher_note", "reviewed_by", "candidate", "evidence"]


class ProposalViewSet(OrgScopedViewSet):
    queryset = StudentProposal.objects.all()
    serializer_class = ProposalSerializer
    capabilities = {"read": None, "create": "engage.participate", "update": "engage.participate", "partial_update": "engage.participate",
                    "destroy": "engage.participate", "submit": "engage.participate", "review": "engage.supervise", "forward": "decisions.model"}

    def scope_queryset(self, qs):
        return qs

    def get_queryset(self):
        qs = super().get_queryset().select_related("created_by", "club")
        if not (has_capability(self.membership, "engage.supervise") or has_capability(self.membership, "decisions.model")):
            qs = qs.filter(Q(created_by=self.request.user) | Q(club__memberships__user=self.request.user)).distinct()
        return qs

    def perform_update(self, serializer):
        if serializer.instance.status not in ("draft", "returned"):
            raise exceptions.ValidationError({"detail": "Submitted proposals cannot be edited."})
        super().perform_update(serializer)

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        p = self.get_object()
        if p.created_by_id != request.user.id or p.status not in ("draft", "returned"):
            raise exceptions.ValidationError({"detail": "Only your own draft can be submitted."})
        p.status = "submitted"
        p.save()
        if p.club and p.club.supervisor:
            notify(self.org, [p.club.supervisor], "engage.proposal", f"Student proposal: {p.title}", link="/engage/review")
        record(request, "proposal.submit", p)
        return Response(self.get_serializer(p).data)

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        p = self.get_object()
        decision = request.data.get("decision")
        note = str(request.data.get("note", "")).strip()
        if p.status != "submitted":
            raise exceptions.ValidationError({"detail": "Only submitted proposals can be reviewed."})
        if decision not in ("endorse", "return", "decline"):
            raise exceptions.ValidationError({"decision": "Choose endorse, return or decline."})
        if decision != "endorse" and not note:
            raise exceptions.ValidationError({"note": "Explain your decision to the students."})
        p.status = {"endorse": "endorsed", "return": "returned", "decline": "declined"}[decision]
        p.teacher_note, p.reviewed_by = note, request.user
        p.save()
        notify(self.org, [p.created_by], "engage.proposal", f"Your proposal was {p.get_status_display().lower()}", note, "/engage")
        record(request, f"proposal.{decision}", p)
        return Response(self.get_serializer(p).data)

    @action(detail=True, methods=["post"])
    def forward(self, request, pk=None):
        """An endorsed student idea becomes a Decision Studio candidate. Estimates are marked as assumptions."""
        p = self.get_object()
        if p.status != "endorsed":
            raise exceptions.ValidationError({"detail": "Only teacher-endorsed proposals can be forwarded."})
        c = Candidate.objects.create(organization=self.org, created_by=request.user, site=p.site, title=p.title,
                                     description=f"Student proposal. Problem: {p.problem}\n\nAction: {p.proposed_action}\n\nExpected: {p.expected_benefit}",
                                     capital_cost=p.estimated_cost or 0, category="student", evidence_status="assumed", source="engage",
                                     source_ref=str(p.pk), status="draft")
        p.candidate, p.status = c, "forwarded"
        p.save()
        record(request, "proposal.forward", p, {"candidate": c.pk})
        return Response(self.get_serializer(p).data)


class CertificateSerializer(OrgSerializer):
    recipient_name = serializers.CharField(source="recipient.display_name", read_only=True)
    issued_by_name = serializers.CharField(source="issued_by.display_name", read_only=True)

    class Meta:
        model = Certificate
        fields = "__all__"
        read_only_fields = ["issued_by", "code", "verified_hours", "revoked"]


class CertificateViewSet(OrgScopedViewSet):
    queryset = Certificate.objects.all()
    serializer_class = CertificateSerializer
    site_field = None
    http_method_names = ["get", "post", "head", "options"]
    capabilities = {"read": None, "create": "engage.certify", "revoke": "engage.certify"}

    def get_queryset(self):
        qs = super().get_queryset().select_related("recipient", "issued_by")
        if not has_capability(self.membership, "engage.supervise"):
            qs = qs.filter(recipient=self.request.user)
        return qs

    def perform_create(self, serializer):
        recipient = serializer.validated_data["recipient"]
        contributions = serializer.validated_data.get("contributions") or []
        if not contributions:
            raise exceptions.ValidationError({"contributions": "A certificate must cite verified contributions."})
        bad = [c.pk for c in contributions if c.status != "verified" or c.created_by_id != recipient.id]
        if bad:
            raise exceptions.ValidationError({"contributions": f"Contributions {bad} are not verified contributions by this student."})
        hours = sum((c.verified_hours or 0 for c in contributions), Decimal(0))
        obj = serializer.save(organization=self.org, created_by=self.request.user, issued_by=self.request.user, verified_hours=hours)
        notify(self.org, [recipient], "engage.certificate", f"Certificate issued: {obj.title}", link="/engage/portfolio")
        record(self.request, "certificate.issue", obj, {"hours": str(hours)})

    @action(detail=True, methods=["post"])
    def revoke(self, request, pk=None):
        cert = self.get_object()
        cert.revoked = True
        cert.save()
        record(request, "certificate.revoke", cert)
        return Response(self.get_serializer(cert).data)


class PublicThrottle(AnonRateThrottle):
    scope = "public"


@api_view(["GET"])
@permission_classes([permissions.AllowAny])
@throttle_classes([PublicThrottle])
def verify_certificate(request, code):
    cert = Certificate.objects.select_related("organization", "recipient").filter(code=str(code).upper()[:12]).first()
    if cert is None:
        raise exceptions.NotFound("No certificate with this code.")
    # Minimal disclosure: holder of the code learns only what is printed on the certificate.
    return Response({"valid": not cert.revoked, "institution": cert.organization.name, "recipient": cert.recipient.display_name, "title": cert.title,
                     "verified_hours": float(cert.verified_hours), "issued_at": cert.issued_at.date(), "revoked": cert.revoked})


@api_view(["GET"])
def impact_portfolio(request):
    """Individual (own) or team portfolio. Only verified contributions count toward recognition."""
    m = require(request, "assistant.use")
    org = m.organization
    user_id = request.query_params.get("user")
    if user_id and str(user_id) != str(request.user.id) and not has_capability(m, "engage.supervise"):
        raise exceptions.PermissionDenied("Student portfolios are private to the student and supervising staff.")
    uid = user_id or request.user.id
    mine = Contribution.objects.filter(organization=org, created_by_id=uid)
    verified = mine.filter(status="verified")
    clubs = Club.objects.filter(organization=org, memberships__user_id=uid)
    return Response({
        "verified_hours": float(verified.aggregate(s=Sum("verified_hours"))["s"] or 0),
        "verified_contributions": verified.count(), "pending": mine.filter(status="submitted").count(),
        "impact": list(verified.exclude(impact_unit="").values("impact_unit").annotate(total=Sum("impact_value"))),
        "certificates": CertificateSerializer(Certificate.objects.filter(organization=org, recipient_id=uid, revoked=False), many=True, context={"request": request, "organization": org}).data,
        "quizzes_passed": QuizAttempt.objects.filter(user_id=uid, passed=True, quiz__organization=org).values("quiz").distinct().count(),
        "teams": [{"id": c.id, "name": c.name, **ClubSerializer(c, context={"request": request, "organization": org}).data["team_impact"]} for c in clubs],
        "recent": ContributionSerializer(mine.order_by("-created_at")[:10], many=True, context={"request": request, "organization": org}).data,
    })
