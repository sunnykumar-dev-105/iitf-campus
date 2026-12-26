import secrets

from django.conf import settings
from django.db import models

from apps.core.models import TenantModel

U = settings.AUTH_USER_MODEL


class Club(TenantModel):
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    supervisor = models.ForeignKey(U, null=True, blank=True, on_delete=models.SET_NULL, related_name="supervised_clubs")
    site = models.ForeignKey("core.Site", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    open_to_join = models.BooleanField(default=True)
    active = models.BooleanField(default=True)


class ClubMembership(models.Model):
    club = models.ForeignKey(Club, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(U, on_delete=models.CASCADE, related_name="club_memberships")
    role = models.CharField(max_length=8, choices=[("member", "Member"), ("lead", "Team lead")], default="member")
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("club", "user")]


class Mission(TenantModel):
    club = models.ForeignKey(Club, null=True, blank=True, on_delete=models.CASCADE, related_name="missions")
    title = models.CharField(max_length=200)
    description = models.TextField()
    category = models.CharField(max_length=40, default="energy")
    evidence_required = models.CharField(max_length=10, choices=[("photo", "Photo"), ("document", "Document"), ("none", "Teacher observation")], default="photo")
    estimated_hours = models.DecimalField(max_digits=5, decimal_places=1, default=1)
    impact_unit = models.CharField(max_length=40, blank=True, help_text="e.g. 'rooms audited', 'kg waste segregated'")
    starts_on = models.DateField(null=True, blank=True)
    ends_on = models.DateField(null=True, blank=True)
    active = models.BooleanField(default=True)


class Contribution(TenantModel):
    STATUS = [("submitted", "Submitted"), ("verified", "Verified by teacher"), ("rejected", "Not accepted"), ("changes_requested", "Changes requested")]
    mission = models.ForeignKey(Mission, null=True, blank=True, on_delete=models.SET_NULL, related_name="contributions")
    club = models.ForeignKey(Club, null=True, blank=True, on_delete=models.SET_NULL, related_name="contributions")
    description = models.TextField()
    hours = models.DecimalField(max_digits=5, decimal_places=1)
    impact_value = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    impact_unit = models.CharField(max_length=40, blank=True)
    evidence = models.ManyToManyField("evidence.EvidenceFile", blank=True, related_name="contributions")
    status = models.CharField(max_length=20, choices=STATUS, default="submitted")
    verified_hours = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)
    verified_by = models.ForeignKey(U, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    verified_at = models.DateTimeField(null=True, blank=True)
    note = models.TextField(blank=True)
    client_uuid = models.UUIDField(null=True, blank=True)


class Event(TenantModel):
    club = models.ForeignKey(Club, null=True, blank=True, on_delete=models.CASCADE, related_name="events")
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    site = models.ForeignKey("core.Site", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    capacity = models.PositiveIntegerField(null=True, blank=True)


class EventAttendance(models.Model):
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="attendance")
    user = models.ForeignKey(U, on_delete=models.CASCADE, related_name="+")
    registered_at = models.DateTimeField(auto_now_add=True)
    attended = models.BooleanField(null=True, help_text="Confirmed by the supervising teacher")

    class Meta:
        unique_together = [("event", "user")]


class LearningModule(TenantModel):
    title = models.CharField(max_length=200)
    summary = models.CharField(max_length=300, blank=True)
    body = models.TextField(help_text="Markdown")
    body_hi = models.TextField(blank=True, help_text="Hindi version (optional)")
    category = models.CharField(max_length=40, default="energy")
    order = models.PositiveIntegerField(default=0)
    published = models.BooleanField(default=True)

    class Meta:
        ordering = ["order", "id"]


class Quiz(TenantModel):
    module = models.OneToOneField(LearningModule, on_delete=models.CASCADE, related_name="quiz")
    questions = models.JSONField(help_text="[{q, options: [..], answer: index, explain}]")
    pass_pct = models.PositiveSmallIntegerField(default=70)


class QuizAttempt(models.Model):
    quiz = models.ForeignKey(Quiz, on_delete=models.CASCADE, related_name="attempts")
    user = models.ForeignKey(U, on_delete=models.CASCADE, related_name="+")
    answers = models.JSONField()
    score_pct = models.PositiveSmallIntegerField()
    passed = models.BooleanField()
    at = models.DateTimeField(auto_now_add=True)


class StudentProposal(TenantModel):
    STATUS = [("draft", "Draft"), ("submitted", "Submitted to teacher"), ("returned", "Returned with feedback"), ("endorsed", "Endorsed by teacher"),
              ("forwarded", "Forwarded to Decision Studio"), ("declined", "Declined")]
    club = models.ForeignKey(Club, null=True, blank=True, on_delete=models.SET_NULL, related_name="proposals")
    site = models.ForeignKey("core.Site", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    title = models.CharField(max_length=200)
    problem = models.TextField()
    proposed_action = models.TextField()
    estimated_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    expected_benefit = models.TextField(blank=True)
    evidence = models.ManyToManyField("evidence.EvidenceFile", blank=True, related_name="+")
    status = models.CharField(max_length=10, choices=STATUS, default="draft")
    teacher_note = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(U, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    candidate = models.OneToOneField("decisions.Candidate", null=True, blank=True, on_delete=models.SET_NULL, related_name="student_proposal")


def certificate_code():
    return secrets.token_hex(6).upper()


class Certificate(TenantModel):
    recipient = models.ForeignKey(U, on_delete=models.CASCADE, related_name="certificates")
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    contributions = models.ManyToManyField(Contribution, related_name="certificates")
    verified_hours = models.DecimalField(max_digits=7, decimal_places=1, default=0)
    issued_by = models.ForeignKey(U, on_delete=models.PROTECT, related_name="+")
    issued_at = models.DateTimeField(auto_now_add=True)
    code = models.CharField(max_length=12, unique=True, default=certificate_code)
    revoked = models.BooleanField(default=False)
