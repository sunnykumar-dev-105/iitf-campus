"""Role -> capability matrix for IITF Campus. Server-side checks use capabilities, never role names directly."""

ROLES = {
    "admin": "Institution administrator",
    "director": "Principal / director",
    "sustainability_officer": "Sustainability officer",
    "facility_manager": "Facility manager",
    "finance": "Finance team",
    "teacher": "Teacher",
    "student": "Student",
    "auditor": "Auditor / verifier",
    "maintenance": "Maintenance worker",
    "staff": "Staff member",
}

ALL = set(ROLES)
NON_STUDENT = ALL - {"student"}
OFFICERS = {"admin", "director", "sustainability_officer"}

CAPABILITIES = {
    "org.manage": {"admin"},
    "members.manage": {"admin"},
    "members.view": NON_STUDENT,
    "audit.view": {"admin", "director", "auditor"},
    "sites.view": ALL,
    "sites.manage": {"admin", "facility_manager", "sustainability_officer"},
    "evidence.submit": ALL - {"auditor"},
    "evidence.view_all": NON_STUDENT,
    "evidence.verify": {"admin", "sustainability_officer", "auditor", "finance"},
    "evidence.delete": {"admin"},
    "assets.view": NON_STUDENT,
    "assets.manage": {"admin", "facility_manager", "maintenance", "sustainability_officer"},
    "readings.view": NON_STUDENT,
    "readings.manage": {"admin", "facility_manager", "maintenance", "sustainability_officer"},
    "factors.manage": {"admin", "sustainability_officer"},
    "esg.view": NON_STUDENT,
    "esg.manage": OFFICERS | {"facility_manager", "teacher"},
    "governance.manage": {"admin", "director", "auditor", "sustainability_officer"},
    "grievance.submit": ALL,
    "grievance.handle": {"admin", "director"},
    "finance.view": OFFICERS | {"finance", "auditor"},
    "finance.manage": {"admin", "finance"},
    "services.view": NON_STUDENT,
    "services.manage": {"admin", "director"},
    "decisions.view": OFFICERS | {"finance", "auditor", "facility_manager"},
    "decisions.model": OFFICERS | {"finance"},
    "decisions.approve": {"admin", "director"},
    "projects.view": NON_STUDENT,
    "projects.manage": OFFICERS | {"facility_manager"},
    "projects.verify": {"admin", "director", "auditor", "sustainability_officer"},
    "tasks.work": NON_STUDENT,
    "expenses.record": {"admin", "finance", "facility_manager"},
    "impact.view": NON_STUDENT,
    "impact.record": OFFICERS | {"facility_manager"},
    "care.report": ALL,
    "care.view_all": NON_STUDENT - {"finance"},
    "care.triage": {"admin", "facility_manager", "sustainability_officer"},
    "care.resolve": {"maintenance", "facility_manager", "admin"},
    "care.verify": {"facility_manager", "sustainability_officer", "admin"},
    "engage.participate": {"student", "teacher"},
    "engage.supervise": {"teacher", "sustainability_officer", "admin"},
    "engage.certify": {"director", "admin"},
    "research.view": OFFICERS | {"auditor", "finance"},
    "research.run": OFFICERS | {"auditor"},
    "reports.view": NON_STUDENT,
    "reports.export": OFFICERS | {"auditor", "finance"},
    "reports.approve": {"admin", "director"},
    "assistant.use": ALL,
}


def capabilities_for(roles):
    roles = set(roles or [])
    return sorted(cap for cap, allowed in CAPABILITIES.items() if roles & allowed)
