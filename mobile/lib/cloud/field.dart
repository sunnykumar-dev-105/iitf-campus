// Pure campus logic for the cloud edition: the place tree, open problems per place,
// meter-reading rules, OCR suggestions and key checks. No Flutter imports.
import 'dart:convert';

const kindLabel = {
  'campus': 'Campus', 'zone': 'Zone', 'building': 'Building', 'floor': 'Floor', 'classroom': 'Classroom', 'lab': 'Lab', 'library': 'Library',
  'office': 'Office', 'hostel': 'Hostel', 'canteen': 'Canteen', 'toilet': 'Toilet', 'outdoor': 'Outdoor', 'plant': 'Plant room', 'other': 'Place',
};

class Site {
  const Site({required this.id, required this.parentId, required this.kind, required this.name, required this.code, required this.path, this.accessible, this.essential = false});
  final String id;
  final String? parentId;
  final String kind;
  final String name;
  final String code;
  final String path;
  final bool? accessible;
  final bool essential;

  factory Site.fromJson(Map<String, dynamic> j) => Site(
      id: j['id'] as String, parentId: j['parent_id'] as String?, kind: j['kind'] as String, name: j['name'] as String, code: j['code'] as String,
      path: (j['path'] ?? '') as String, accessible: j['accessible'] as bool?, essential: j['essential'] == true);
  Map<String, dynamic> toJson() => {'id': id, 'parent_id': parentId, 'kind': kind, 'name': name, 'code': code, 'path': path, 'accessible': accessible, 'essential': essential};
}

class Membership {
  const Membership({required this.orgId, required this.orgName, required this.roles, required this.displayName, this.isDemo = false});
  final String orgId;
  final String orgName;
  final List<String> roles;
  final String displayName;
  final bool isDemo;
  factory Membership.fromJson(Map<String, dynamic> j) {
    final org = (j['organizations'] as Map?)?.cast<String, dynamic>() ?? const {};
    return Membership(orgId: j['org_id'] as String, orgName: (org['name'] ?? 'Campus') as String, roles: ((j['roles'] as List?) ?? const []).cast<String>(),
        displayName: (j['display_name'] ?? '') as String, isDemo: org['is_demo'] == true);
  }
  Map<String, dynamic> toJson() => {'org_id': orgId, 'organizations': {'name': orgName, 'is_demo': isDemo}, 'roles': roles, 'display_name': displayName};
  Set<String> get capabilities => {for (final r in roles) ...?roleCapabilities[r]};
  bool can(String cap) => capabilities.contains(cap);
}

/// Mirror of app.role_capabilities, used only to choose what the phone shows. The database decides every write.
const roleCapabilities = <String, List<String>>{
  'admin': ['org.manage', 'member.manage', 'site.manage', 'service.manage', 'issue.assign', 'issue.verify', 'evidence.upload', 'evidence.confirm', 'plan.create', 'plan.approve', 'budget.manage', 'project.manage', 'project.verify', 'mission.manage', 'space.book', 'audit.read', 'research.run'],
  'facility_manager': ['site.manage', 'service.manage', 'issue.assign', 'issue.resolve', 'issue.verify', 'evidence.upload', 'evidence.confirm', 'plan.create', 'project.manage', 'space.book', 'research.run'],
  'facility_staff': ['issue.resolve', 'evidence.upload', 'evidence.confirm', 'project.complete'],
  'teacher': ['mission.manage', 'space.book', 'evidence.upload'],
  'student': ['mission.join', 'evidence.upload'],
  'finance': ['plan.approve', 'budget.manage', 'audit.read'],
  'verifier': ['issue.verify', 'evidence.verify', 'project.verify', 'audit.read'],
  'researcher': ['plan.create', 'research.run'],
};

/// Children of [parentId] (null = top level), sorted by name.
List<Site> childrenOf(List<Site> sites, String? parentId) {
  final ids = {for (final s in sites) s.id};
  return sites.where((s) => parentId == null ? (s.parentId == null || !ids.contains(s.parentId)) : s.parentId == parentId).toList()..sort((a, b) => a.name.compareTo(b.name));
}

String ancestry(List<Site> sites, Site s) {
  final byId = {for (final x in sites) x.id: x};
  final names = <String>[];
  var p = s.parentId == null ? null : byId[s.parentId];
  while (p != null && names.length < 8) {
    names.insert(0, p.name);
    p = p.parentId == null ? null : byId[p.parentId];
  }
  return names.join(' › ');
}

const openStatuses = {'reported', 'assigned', 'reopened'};

/// Open problems at each place, counting everything below it (a building includes its rooms).
Map<String, int> openProblemsBelow(List<Site> sites, List<Map<String, dynamic>> issues) {
  final pathOf = {for (final s in sites) s.id: s.path};
  final out = <String, int>{};
  for (final i in issues.where((i) => openStatuses.contains(i['status']))) {
    final p = pathOf[i['site_id']];
    if (p == null) continue;
    for (final s in sites) {
      if (p.startsWith(s.path)) out[s.id] = (out[s.id] ?? 0) + 1;
    }
  }
  return out;
}

/// Search by name or code across the whole campus.
List<Site> findPlaces(List<Site> sites, String q) {
  final t = q.trim().toLowerCase();
  if (t.isEmpty) return const [];
  return sites.where((s) => s.name.toLowerCase().contains(t) || s.code.toLowerCase().contains(t)).take(30).toList();
}

String isoDate(DateTime d) => '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// A calendar month as a reading period.
(String, String) monthPeriod(int year, int month) => (isoDate(DateTime(year, month, 1)), isoDate(DateTime(year, month + 1, 0)));

const resources = {
  'electricity_kwh': ('Electricity', 'kWh'), 'water_kl': ('Water', 'kL'), 'diesel_l': ('Diesel', 'L'), 'lpg_kg': ('LPG', 'kg'), 'solar_kwh': ('Solar generation', 'kWh'), 'waste_kg': ('Waste', 'kg'),
};

/// Same rules as the readings table: unavailable has no value; measured or estimated has one, not negative; at most 92 days.
String? checkReading({required String quality, required double? value, required String start, required String end, double? cost}) {
  if (quality == 'unavailable' && value != null) return 'An unavailable reading has no value.';
  if (quality != 'unavailable' && value == null) return 'Enter the value, or mark the reading as unavailable.';
  if (value != null && value < 0) return 'A reading cannot be negative.';
  if (cost != null && cost < 0) return 'The amount cannot be negative.';
  final s = DateTime.tryParse(start), e = DateTime.tryParse(end);
  if (s == null || e == null || e.isBefore(s)) return 'The period must end on or after its start.';
  if (e.difference(s).inDays > 92) return 'A reading covers at most 92 days.';
  return null;
}

class Suggested {
  String? resource;
  double? value;
  double? costInr;
  String? periodStart;
  String? periodEnd;
  String? meter;
  bool get isEmpty => resource == null && costInr == null && periodStart == null && meter == null;
  Map<String, dynamic> toJson() => {
        if (resource != null) 'resource': resource, if (value != null) 'value': value, if (costInr != null) 'cost_inr': costInr,
        if (periodStart != null) 'period_start': periodStart, if (periodEnd != null) 'period_end': periodEnd, if (meter != null) 'meter': meter,
      };
}

double _num(String s) => double.parse(s.replaceAll(',', ''));

String? _iso(String s) {
  final m = RegExp(r'(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})').firstMatch(s);
  if (m == null) return null;
  final y = m[3]!.length == 2 ? 2000 + int.parse(m[3]!) : int.parse(m[3]!);
  final mo = int.parse(m[2]!), d = int.parse(m[1]!);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  final dt = DateTime(y, mo, d);
  return dt.month == mo ? isoDate(dt) : null;
}

/// Likely fields from a bill or meter photo; same patterns as the web app (cloud/app/src/data/ocr.ts). Each is a guess for a person to check.
Suggested suggestFields(String text) {
  final t = text.replaceAll('\r', '');
  final out = Suggested();
  final kwh = RegExp(r'([\d,]+(?:\.\d+)?)[ \t]*(?:kwh|units)\b', caseSensitive: false).firstMatch(t);
  final kl = RegExp(r'([\d,]+(?:\.\d+)?)[ \t]*(?:kl|kilo\s*litres?|m3|cubic)\b', caseSensitive: false).firstMatch(t);
  final labelled = RegExp(r'(?:units?\s*(?:consumed|billed)?|net\s*units|kwh)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)', caseSensitive: false).firstMatch(t);
  if (kwh != null) {
    out..resource = 'electricity_kwh'..value = _num(kwh[1]!);
  } else if (kl != null) {
    out..resource = 'water_kl'..value = _num(kl[1]!);
  } else if (labelled != null) {
    out..resource = 'electricity_kwh'..value = _num(labelled[1]!);
  }
  final amount = RegExp(r'(?:net\s*amount|amount\s*payable|total\s*(?:amount|payable)|bill\s*amount|amount\s*due)\s*(?:\(?(?:rs\.?|inr|₹)\)?)?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)', caseSensitive: false).firstMatch(t);
  if (amount != null) out.costInr = _num(amount[1]!);
  final period = RegExp(r'(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\s*(?:to|-|–)\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})', caseSensitive: false).firstMatch(t);
  if (period != null) {
    out..periodStart = _iso(period[1]!)..periodEnd = _iso(period[2]!);
  }
  final meter = RegExp(r'meter\s*(?:no\.?|number|id)\s*[:\-]?\s*([A-Z0-9-]{4,})', caseSensitive: false).firstMatch(t);
  if (meter != null) out.meter = meter[1];
  return out;
}

String? checkCloudUrl(String url) {
  final u = url.trim().replaceAll(RegExp(r'/+$'), '');
  return RegExp(r'^https://[a-z0-9]{20}\.supabase\.co$').hasMatch(u) ? null : 'Use the project address, like https://abcdefghijklmnopqrst.supabase.co';
}

/// Only a publishable (public) key may live on a phone. Secret and service-role keys are refused.
String? checkPublishableKey(String key) {
  final k = key.trim();
  if (k.isEmpty) return 'Paste the publishable key from the project’s API settings.';
  if (k.startsWith('sb_secret_')) return 'That is a secret key. Never put it on a phone; use the publishable key.';
  if (k.startsWith('sb_publishable_')) return null;
  final parts = k.split('.');
  if (parts.length == 3) {
    try {
      final payload = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(parts[1])))) as Map;
      if (payload['role'] == 'anon') return null;
      return 'That key has the "${payload['role']}" role. Only the publishable (anon) key may be used here.';
    } catch (_) {
      return 'This does not look like a Supabase key.';
    }
  }
  return 'This does not look like a Supabase publishable key.';
}

/// Room tags hold the place code as plain text ("SCI-L2" or "IITF:SCI-L2"). Links are never opened.
Site? resolvePlaceTag(String raw, List<Site> sites) {
  var code = raw.trim();
  if (code.toUpperCase().startsWith('IITF:')) code = code.substring(5).trim();
  if (code.isEmpty || code.length > 40 || code.contains('://')) return null;
  return sites.where((s) => s.code.toUpperCase() == code.toUpperCase()).firstOrNull;
}

String safeFileName(String name, String mime) {
  final ext = mime == 'application/pdf' ? 'pdf' : mime == 'image/png' ? 'png' : mime == 'image/webp' ? 'webp' : 'jpg';
  var base = name.replaceAll(RegExp(r'\.[^.]+$'), '').replaceAll(RegExp(r'[^A-Za-z0-9._-]+'), '-').replaceAll(RegExp(r'^[-.]+|[-.]+$'), '');
  if (base.length > 60) base = base.substring(0, 60);
  if (base.isEmpty) base = 'file';
  return '$base.$ext';
}

String? mimeFor(String path) {
  final p = path.toLowerCase();
  if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.webp')) return 'image/webp';
  if (p.endsWith('.pdf')) return 'application/pdf';
  return null;
}
