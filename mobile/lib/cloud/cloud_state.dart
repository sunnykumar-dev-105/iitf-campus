import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart' show ApiException;
import '../queue.dart';
import 'cloud_api.dart';
import 'cloud_sync.dart';
import 'field.dart';

/// Build-time defaults (both public): flutter build apk --dart-define=SUPABASE_URL=... --dart-define=SUPABASE_PUBLISHABLE_KEY=...
const defaultCloudUrl = String.fromEnvironment('SUPABASE_URL');
const defaultCloudKey = String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY');

class TeamRef {
  const TeamRef({required this.id, required this.name, required this.missionTitle, required this.theme, required this.endsOn});
  final String id;
  final String name;
  final String missionTitle;
  final String theme;
  final String endsOn;
  factory TeamRef.fromJson(Map<String, dynamic> j) {
    final t = (j['teams'] as Map).cast<String, dynamic>();
    final m = ((t['missions'] as Map?) ?? const {}).cast<String, dynamic>();
    return TeamRef(id: t['id'] as String, name: t['name'] as String, missionTitle: (m['title'] ?? '') as String, theme: (m['theme'] ?? '') as String, endsOn: (m['ends_on'] ?? '') as String);
  }
  Map<String, dynamic> toJson() => {'teams': {'id': id, 'name': name, 'missions': {'title': missionTitle, 'theme': theme, 'ends_on': endsOn}}};
}

/// Signed-in person on a campus workspace, and what the phone keeps for offline work.
class CloudState extends ChangeNotifier {
  CloudState({required this.api, required this.queue, required this.pendingDir}) : syncer = CloudSyncer(queue, api);
  final CloudApi api;
  final OfflineQueue queue;
  final CloudSyncer syncer;
  final String pendingDir;

  List<Membership> memberships = [];
  Membership? membership;
  List<Site> sites = [];
  List<Map<String, dynamic>> issues = []; // from issue_board: confidential reporters are hidden by the database
  List<TeamRef> teams = [];
  DateTime? refreshedAt;
  bool online = true;
  bool sessionExpired = false;
  int unsent = 0;
  String? loadError;

  bool get signedIn => api.session != null && membership != null;
  bool can(String cap) => membership?.can(cap) ?? false;
  String? get userId => api.session?.userId;
  QueueScope? get scope => api.session == null || membership == null ? null : QueueScope(user: api.session!.userId, org: membership!.orgId, server: api.url);

  List<Map<String, dynamic>> get assignedToMe => issues.where((i) => i['assignee'] == userId && (i['status'] == 'assigned' || i['status'] == 'reopened')).toList();
  List<Map<String, dynamic>> get reportedByMe => issues.where((i) => i['reporter'] == userId).toList();

  String get _cacheKey => 'cloud|${api.url}|${membership?.orgId}|${api.session?.userId}';
  static String _orgKey(String url, String user) => 'cloud-org|$url|$user';

  Future<void> start() async {
    await api.load();
    if (api.session == null) return;
    await _restoreCache();
    await reload();
  }

  Future<void> signIn(String email, String password) async {
    await api.signIn(email, password);
    sessionExpired = false;
    await reload();
    if (membership == null) {
      final msg = loadError ?? 'This account is not a member of any campus yet. Ask your administrator for an invitation.';
      await api.signOut();
      throw ApiException(403, msg);
    }
  }

  Future<void> signOut() async {
    await api.signOut();
    memberships = [];
    membership = null;
    sites = [];
    issues = [];
    teams = [];
    notifyListeners();
  }

  Future<void> chooseWorkspace(String orgId) async {
    membership = memberships.firstWhere((m) => m.orgId == orgId, orElse: () => memberships.first);
    await (await SharedPreferences.getInstance()).setString(_orgKey(api.url, api.session!.userId), membership!.orgId);
    sites = [];
    issues = [];
    teams = [];
    await _restoreCache();
    await reload();
  }

  Future<void> reload() async {
    final s = api.session;
    if (s == null) return;
    try {
      final ms = await api.select('memberships', 'select=org_id,roles,display_name,organizations(name,is_demo)&user_id=eq.${s.userId}&active=is.true');
      memberships = ms.map(Membership.fromJson).toList();
      final saved = (await SharedPreferences.getInstance()).getString(_orgKey(api.url, s.userId));
      membership = memberships.isEmpty ? null : memberships.firstWhere((m) => m.orgId == saved, orElse: () => memberships.first);
      if (membership == null) {
        loadError = 'This account is not a member of any campus yet. Ask your administrator for an invitation.';
        notifyListeners();
        return;
      }
      final org = membership!.orgId;
      final r = await Future.wait([
        api.select('sites', 'select=id,parent_id,kind,name,code,path,accessible,essential&org_id=eq.$org&active=is.true&order=path'),
        api.select('issue_board', 'select=id,site_id,category,title,status,priority,confidential,reporter,assignee,due_at,created_at&org_id=eq.$org&order=created_at.desc&limit=400'),
        api.select('team_members', 'select=team_id,teams(id,name,missions(title,theme,ends_on))&user_id=eq.${s.userId}&org_id=eq.$org'),
      ]);
      sites = r[0].map(Site.fromJson).toList();
      issues = r[1];
      teams = r[2].where((t) => t['teams'] != null).map(TeamRef.fromJson).toList();
      refreshedAt = DateTime.now();
      loadError = null;
      online = true;
      await _saveCache();
    } on ApiException catch (e) {
      if (e.offline) {
        online = false;
      } else if (e.status == 401) {
        await _expire();
      } else {
        loadError = e.message;
      }
    }
    await refreshCount();
    notifyListeners();
  }

  Future<void> _saveCache() async {
    await (await SharedPreferences.getInstance()).setString(_cacheKey, jsonEncode({
      'memberships': memberships.map((m) => m.toJson()).toList(), 'sites': sites.map((x) => x.toJson()).toList(),
      'issues': issues, 'teams': teams.map((t) => t.toJson()).toList(), 'at': refreshedAt?.toIso8601String(),
    }));
  }

  Future<void> _restoreCache() async {
    final s = api.session;
    if (s == null) return;
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_orgKey(api.url, s.userId));
    if (membership == null && saved != null) {
      final raw = prefs.getString('cloud|${api.url}|$saved|${s.userId}');
      if (raw != null) {
        final j = jsonDecode(raw) as Map<String, dynamic>;
        memberships = (j['memberships'] as List).map((m) => Membership.fromJson((m as Map).cast<String, dynamic>())).toList();
        membership = memberships.where((m) => m.orgId == saved).firstOrNull;
      }
    }
    if (membership == null) return;
    final raw = prefs.getString(_cacheKey);
    if (raw == null) return;
    final j = jsonDecode(raw) as Map<String, dynamic>;
    sites = (j['sites'] as List).map((x) => Site.fromJson((x as Map).cast<String, dynamic>())).toList();
    issues = (j['issues'] as List).map((x) => (x as Map).cast<String, dynamic>()).toList();
    teams = (j['teams'] as List).map((x) => TeamRef.fromJson((x as Map).cast<String, dynamic>())).toList();
    refreshedAt = j['at'] == null ? null : DateTime.tryParse(j['at'] as String);
    notifyListeners();
  }

  Future<void> _expire() async {
    sessionExpired = true;
    await api.signOut();
    membership = null;
    notifyListeners();
  }

  Future<void> enqueue(QueueItem item) async {
    final sc = scope;
    if (sc == null) throw StateError('Sign in before saving work.');
    await queue.add(item, sc);
    await refreshCount();
  }

  /// Problem reports still on this phone (shown in "Mine" until they are sent).
  Future<List<QueueItem>> queuedReports() async {
    final sc = scope;
    if (sc == null) return const [];
    return (await queue.unsent(sc)).where((i) => i.kind == 'issues').toList();
  }

  Future<void> refreshCount() async {
    final sc = scope;
    unsent = sc == null ? 0 : (await queue.unsent(sc)).where((i) => cloudTables.contains(i.kind)).length;
    notifyListeners();
  }

  Future<String> sync() async {
    final sc = scope;
    if (sc == null) return 'Sign in to sync.';
    final r = await syncer.flush(sc);
    if (syncer.needsSignIn) {
      await _expire();
      return 'Your session expired. Sign in again; your saved items are kept.';
    }
    await refreshCount();
    if (r.synced > 0) unawaited(reload());
    return r.failed == 0 ? (r.synced == 0 ? (unsent == 0 ? 'Nothing to sync.' : 'Saved on this phone; will send when online.') : 'Sent ${r.synced} item(s).') : 'Sent ${r.synced}; ${r.failed} need attention.';
  }

  /// Marks a repair done. Needs a connection: the database checks the assignee and the issue's state at that moment.
  Future<void> resolve(String issueId, String note) async {
    await api.rpc('resolve_issue', {'p_issue': issueId, 'p_note': note});
    await reload();
  }
}
