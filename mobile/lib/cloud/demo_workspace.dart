// The fictional demo workspace: an in-memory stand-in for the Supabase endpoints the phone
// uses, run on the phone itself through an http MockClient. Nothing is sent over the network.
// It applies the rules the database applies on these paths (scope filtering, insert guards,
// unique constraints), so the demo goes through the real client, queue and sync code. The tests
// use the same class. It is not a substitute for the database tests in cloud/supabase/tests.
// Everything resets when the app restarts.
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const demoUrl = 'https://demo0on0this0phone00.supabase.co'; // never contacted
const demoKey = 'sb_publishable_demo_on_this_phone';
const demoPassword = 'pw'; // demo personas only; the demo server is in memory on the phone
const org = '00000000-0000-4000-8000-00000000ca01';

class DemoUser {
  DemoUser(this.id, this.email, this.roles, this.name);
  final String id;
  final String email;
  final List<String> roles;
  final String name;
}

class DemoWorkspace {
  bool offline = false;
  int requests = 0;
  final users = <DemoUser>[
    DemoUser('u-priya', 'priya@example.test', ['student'], 'Priya Singh'),
    DemoUser('u-imran', 'imran@example.test', ['facility_staff'], 'Imran Shaikh'),
    DemoUser('u-ravi', 'ravi@example.test', ['facility_manager'], 'Ravi Kulkarni'),
    DemoUser('u-neha', 'neha@example.test', ['finance'], 'Neha Joshi'),
  ];
  final tokens = <String, String>{};
  final refreshTokens = <String, String>{};
  final objects = <String, List<int>>{};
  final rows = <String, List<Map<String, dynamic>>>{'issues': [], 'readings': [], 'evidence': [], 'submissions': []};
  final inserts = <String>[];
  final rpcs = <String>[];
  int _n = 0;

  final sites = <Map<String, dynamic>>[
    {'id': 'campus', 'parent_id': null, 'kind': 'campus', 'name': 'Riverbend Institute', 'code': 'RB', 'path': 'RB/', 'accessible': true, 'essential': false},
    {'id': 'sci', 'parent_id': 'campus', 'kind': 'building', 'name': 'Science Block', 'code': 'SCI', 'path': 'RB/SCI/', 'accessible': true, 'essential': false},
    {'id': 'chem2', 'parent_id': 'sci', 'kind': 'lab', 'name': 'Chemistry Lab 2', 'code': 'SCI-L2', 'path': 'RB/SCI/SCI-L2/', 'accessible': false, 'essential': true},
    {'id': 'lib', 'parent_id': 'campus', 'kind': 'library', 'name': 'Central Library', 'code': 'LIB', 'path': 'RB/LIB/', 'accessible': true, 'essential': false},
  ];
  final teams = <String, Map<String, dynamic>>{
    't1': {'id': 't1', 'name': 'Watts Up', 'members': ['u-priya'], 'missions': {'title': 'Switch-off audit', 'theme': 'energy', 'ends_on': '2027-01-31'}},
  };

  DemoWorkspace() {
    rows['issues']!.addAll([
      {'id': 'i1', 'org_id': org, 'site_id': 'chem2', 'category': 'electrical', 'title': 'Fume hood light flickers', 'status': 'assigned', 'priority': 'high', 'confidential': false, 'reporter': 'u-ravi', 'assignee': 'u-imran', 'due_at': '2026-12-29T10:00:00Z', 'created_at': '2026-12-27T10:00:00Z'},
      {'id': 'i2', 'org_id': org, 'site_id': 'lib', 'category': 'safety', 'title': 'Loose stair rail', 'status': 'reported', 'priority': 'normal', 'confidential': true, 'reporter': 'u-priya', 'assignee': null, 'due_at': null, 'created_at': '2026-12-26T10:00:00Z'},
    ]);
  }

  http.Client client() => MockClient(handle);

  DemoUser? _user(http.Request r) {
    final id = tokens[(r.headers['Authorization'] ?? '').replaceFirst('Bearer ', '')];
    return id == null ? null : users.firstWhere((u) => u.id == id);
  }

  bool _can(DemoUser u, String cap) => u.roles.any((r) => (const {
        'student': ['mission.join', 'evidence.upload'],
        'facility_staff': ['issue.resolve', 'evidence.upload', 'evidence.confirm'],
        'facility_manager': ['issue.assign', 'issue.resolve', 'evidence.upload', 'evidence.confirm'],
        'finance': ['plan.approve'],
      }[r] ?? const <String>[]).contains(cap));

  http.Response _json(Object body, [int status = 200]) => http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json'});
  http.Response _err(int status, String code, String message) => _json({'code': code, 'message': message}, status);

  Future<http.Response> handle(http.Request r) async {
    requests++;
    if (offline) throw const SocketException('offline');
    if (r.headers['apikey'] != demoKey) return _err(401, 'PGRST301', 'Invalid API key');
    final path = r.url.path;
    if (path == '/auth/v1/token') {
      final body = jsonDecode(r.body) as Map;
      final DemoUser? u;
      if (r.url.queryParameters['grant_type'] == 'password') {
        u = users.where((x) => x.email == body['email'] && body['password'] == demoPassword).firstOrNull;
      } else {
        final id = refreshTokens.remove(body['refresh_token']);
        u = id == null ? null : users.firstWhere((x) => x.id == id);
      }
      if (u == null) return _json({'error': 'invalid_grant'}, 400);
      final a = 'a${_n++}', rt = 'r${_n++}';
      tokens[a] = u.id;
      refreshTokens[rt] = u.id;
      return _json({'access_token': a, 'refresh_token': rt, 'expires_in': 3600, 'user': {'id': u.id, 'email': u.email}});
    }
    if (path == '/auth/v1/logout') return http.Response('', 204);
    final u = _user(r);
    if (u == null) return _err(401, 'PGRST303', 'JWT expired');
    if (path.startsWith('/storage/v1/object/evidence/')) {
      final key = path.substring('/storage/v1/object/evidence/'.length);
      if (!_can(u, 'evidence.upload')) return _json({'statusCode': '403', 'error': 'Unauthorized', 'message': 'new row violates row-level security policy'}, 400);
      if (objects.containsKey(key)) return _json({'statusCode': '409', 'error': 'Duplicate', 'message': 'The resource already exists'}, 400);
      objects[key] = r.bodyBytes;
      return _json({'Key': 'evidence/$key'});
    }
    if (path.startsWith('/rest/v1/rpc/')) return _rpc(u, path.substring('/rest/v1/rpc/'.length), (jsonDecode(r.body) as Map).cast<String, dynamic>());
    final table = path.replaceFirst('/rest/v1/', '');
    if (r.method == 'GET') return _select(u, table);
    return _insert(u, table, (jsonDecode(r.body) as Map).cast<String, dynamic>(), r.headers['Prefer'] ?? '');
  }

  http.Response _select(DemoUser u, String table) {
    switch (table) {
      case 'memberships':
        return _json([{'org_id': org, 'roles': u.roles, 'display_name': u.name, 'organizations': {'name': 'Riverbend Institute (fictional demo campus)', 'is_demo': true}}]);
      case 'sites':
        return _json(sites);
      case 'issue_board':
        // Confidential reporters are hidden from everyone except the reporter and people who assign work.
        return _json([
          for (final i in rows['issues']!) {...i, 'reporter': i['confidential'] == true && i['reporter'] != u.id && !_can(u, 'issue.assign') ? null : i['reporter']}
        ]);
      case 'issues':
        return _err(403, '42501', 'permission denied for table issues');
      case 'team_members':
        return _json([
          for (final t in teams.values)
            if ((t['members'] as List).contains(u.id)) {'team_id': t['id'], 'teams': {'id': t['id'], 'name': t['name'], 'missions': t['missions']}}
        ]);
      default:
        return _json(rows[table] ?? const []);
    }
  }

  http.Response _insert(DemoUser u, String table, Map<String, dynamic> row, String prefer) {
    final list = rows[table]!;
    if (prefer.contains('ignore-duplicates') && list.any((x) => x['id'] == row['id'])) return http.Response('', 201);
    if (row['org_id'] != org) return _err(403, '42501', 'new row violates row-level security policy');
    String? needed;
    switch (table) {
      case 'evidence':
        if (!_can(u, 'evidence.upload')) return _err(403, '42501', 'new row violates row-level security policy');
        if (!objects.containsKey(row['storage_path'])) return _err(400, '22023', 'file not uploaded');
        if (list.any((e) => e['sha256'] == row['sha256'])) return _err(409, '23505', 'duplicate key value violates unique constraint "evidence_org_id_sha256_key"');
      case 'readings':
        if (!_can(u, 'evidence.confirm')) return _err(403, '42501', 'new row violates row-level security policy for table "readings"');
        if ((row['quality'] == 'unavailable') != (row['value'] == null)) return _err(400, '23514', 'new row violates check constraint');
        if (list.any((x) => x['site_id'] == row['site_id'] && x['resource'] == row['resource'] && x['period_start'] == row['period_start'])) {
          return _err(409, '23505', 'duplicate key value violates unique constraint "readings_one_per_period"');
        }
        needed = row['evidence_id'] as String?;
      case 'issues':
        needed = row['photo_id'] as String?;
      case 'submissions':
        if (!(teams[row['team_id']]?['members'] as List? ?? const []).contains(u.id)) return _err(403, '42501', 'new row violates row-level security policy for table "submissions"');
        needed = row['evidence_id'] as String?;
    }
    if (needed != null && !rows['evidence']!.any((e) => e['id'] == needed)) return _err(409, '23503', 'photo has not synced yet');
    list.add({...row, if (table == 'issues') ...{'status': 'reported', 'reporter': u.id, 'assignee': null}, 'by': u.id});
    inserts.add('$table:${row['id']}');
    return http.Response('', 201);
  }

  http.Response _rpc(DemoUser u, String name, Map<String, dynamic> args) {
    if (name != 'resolve_issue') return _err(404, 'PGRST202', 'function not found');
    final i = rows['issues']!.where((x) => x['id'] == args['p_issue']).firstOrNull;
    if (i == null) return _err(404, 'P0002', 'issue not found');
    if (!_can(u, 'issue.resolve')) return _err(403, '42501', 'missing capability issue.resolve');
    if (i['assignee'] != u.id && !_can(u, 'issue.assign')) return _err(403, '42501', 'only the assignee can resolve this issue');
    if ((args['p_note'] as String).trim().length < 10) return _err(400, '22023', 'describe what was done (at least 10 characters)');
    i['status'] = 'resolved';
    rpcs.add('resolve_issue:${i['id']}');
    return http.Response('', 204);
  }
}

/// People a visitor can act as in the demo (email, label).
const demoPeople = <(String, String)>[
  ('priya@example.test', 'Priya · Student'),
  ('imran@example.test', 'Imran · Facility staff'),
  ('ravi@example.test', 'Ravi · Facility manager'),
];
