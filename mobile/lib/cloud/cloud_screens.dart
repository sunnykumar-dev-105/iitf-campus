// IITF Campus, cloud edition: place-first. Find a room (browse, search or scan its tag),
// then report a problem, record a meter reading or see what is open there.
// Repairs for facility staff, mission work for students, and "Mine" for everyone.
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show PlatformException;
import 'package:image_picker/image_picker.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../api.dart' show ApiException;
import '../queue.dart';
import 'cloud_state.dart';
import 'cloud_sync.dart';
import 'demo_workspace.dart';
import 'field.dart';
import 'ocr_device.dart';

const forest = Color(0xFF1F4D3A);
const leaf = Color(0xFF6FA36B);
const paper = Color(0xFFF6F3EC);

typedef PickImage = Future<String?> Function(bool camera);

Future<String?> pickWithCamera(bool camera) async =>
    (await ImagePicker().pickImage(source: camera ? ImageSource.camera : ImageSource.gallery, imageQuality: 82, maxWidth: 1600, maxHeight: 1600))?.path;

/// Runs the picker and explains a refused permission instead of failing silently.
Future<String?> pickExplained(BuildContext context, PickImage pick, bool camera) async {
  try {
    return await pick(camera);
  } on PlatformException catch (e) {
    if (!context.mounted) return null;
    final denied = e.code.contains('denied') || e.code.contains('access');
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      duration: const Duration(seconds: 8),
      content: Text(denied
          ? (camera
              ? 'Camera access is off for IITF Campus. Allow it in Settings › Apps › IITF Campus › Permissions, or choose a photo from the Gallery.'
              : 'Photo access is off for IITF Campus. Allow it in Settings › Apps › IITF Campus › Permissions, or take a photo instead.')
          : 'Could not open the ${camera ? 'camera' : 'gallery'}. Try again, or use the ${camera ? 'Gallery' : 'camera'}.'),
    ));
    return null;
  }
}

class CloudScope extends InheritedNotifier<CloudState> {
  const CloudScope({super.key, required CloudState state, required this.reader, required this.pick, this.scanner = true, required super.child}) : super(notifier: state);
  final TextReader reader;
  final PickImage pick;
  final bool scanner;
  CloudState get state => notifier!;
  static CloudScope of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<CloudScope>()!;
}

void say(BuildContext c, String msg) => ScaffoldMessenger.of(c).showSnackBar(SnackBar(content: Text(msg), behavior: SnackBarBehavior.floating));

ThemeData campusTheme(Brightness b) {
  final scheme = ColorScheme.fromSeed(seedColor: forest, secondary: leaf, brightness: b, surface: b == Brightness.light ? paper : const Color(0xFF0D1711));
  return ThemeData(
    colorScheme: scheme,
    useMaterial3: true,
    appBarTheme: AppBarTheme(backgroundColor: scheme.surface, foregroundColor: scheme.onSurface, centerTitle: false),
    inputDecorationTheme: InputDecorationTheme(border: OutlineInputBorder(borderRadius: BorderRadius.circular(16)), filled: true),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(48, 54), shape: const StadiumBorder())),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 48), shape: const StadiumBorder())),
    cardTheme: CardTheme(elevation: 0, color: b == Brightness.light ? Colors.white : const Color(0xFF15241B), margin: const EdgeInsets.symmetric(vertical: 5), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
    chipTheme: const ChipThemeData(shape: StadiumBorder()),
  );
}

const categories = {'electrical': 'Electrical', 'water': 'Water leak', 'sanitation': 'Toilets', 'accessibility': 'Access barrier', 'safety': 'Safety', 'furniture': 'Furniture', 'cleanliness': 'Cleanliness', 'waste': 'Waste', 'other': 'Other'};
const statusText = {'reported': 'Reported', 'assigned': 'Assigned', 'resolved': 'Fixed, awaiting check', 'verified': 'Fixed and checked', 'reopened': 'Reopened', 'closed': 'Closed'};

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

class CloudSignInScreen extends StatefulWidget {
  const CloudSignInScreen({super.key, required this.onConnect, required this.onServerEdition, this.onDemo, this.url = '', this.key_ = '', this.expired = false});
  final Future<void> Function(String url, String key, String email, String password) onConnect;
  final Future<void> Function(String email)? onDemo;
  final VoidCallback onServerEdition;
  final String url;
  final String key_;
  final bool expired;
  @override
  State<CloudSignInScreen> createState() => _CloudSignInScreenState();
}

class _CloudSignInScreenState extends State<CloudSignInScreen> {
  late final url = TextEditingController(text: widget.url);
  late final key = TextEditingController(text: widget.key_);
  final email = TextEditingController();
  final password = TextEditingController();
  bool busy = false;
  String? error;

  Future<void> go() async {
    final e = checkCloudUrl(url.text) ?? checkPublishableKey(key.text);
    if (e != null) return setState(() => error = e);
    if (email.text.trim().isEmpty || password.text.isEmpty) return setState(() => error = 'Enter your email and password.');
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.onConnect(url.text.trim().replaceAll(RegExp(r'/+$'), ''), key.text.trim(), email.text.trim(), password.text);
    } on ApiException catch (x) {
      if (mounted) setState(() => error = x.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> demo(String who) async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.onDemo!(who);
    } on ApiException catch (x) {
      if (mounted) setState(() => error = x.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget demoCard(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Try the fictional demo', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 4),
            const Text('No account needed. It runs on this phone with made-up data, sends nothing anywhere and resets when the app restarts. Camera, text reading, QR codes and offline saving work as in a real workspace.'),
            const SizedBox(height: 12),
            Wrap(spacing: 8, runSpacing: 8, children: [
              for (final (who, label) in demoPeople) OutlinedButton(onPressed: busy ? null : () => demo(who), child: Text(label)),
            ]),
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final preset = widget.url.isNotEmpty && widget.key_.isNotEmpty;
    return Scaffold(
      body: SafeArea(
        // Built eagerly (a short form), so every field exists even on small screens.
        child: SingleChildScrollView(padding: const EdgeInsets.all(24), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const SizedBox(height: 24),
          const CircleAvatar(radius: 28, backgroundColor: forest, child: Icon(Icons.park_outlined, color: Colors.white)),
          const SizedBox(height: 12),
          Text('IITF Campus', style: Theme.of(context).textTheme.headlineMedium),
          const Text('Report problems where you find them, record meter readings and do mission work. Works offline.'),
          const SizedBox(height: 20),
          if (widget.onDemo != null) ...[demoCard(context), const SizedBox(height: 20), Text('Sign in to your workspace', style: Theme.of(context).textTheme.titleMedium)],
          if (widget.expired) const Card(child: ListTile(leading: Icon(Icons.lock_clock), title: Text('Your session expired. Sign in again; items saved on this phone are kept and sent only for your account.'))),
          ExpansionTile(
            initiallyExpanded: !preset,
            tilePadding: EdgeInsets.zero,
            title: const Text('Campus workspace'),
            subtitle: Text(preset ? 'Set by your campus administrator' : 'Project address and publishable key'),
            children: [
              TextField(controller: url, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'Project address')),
              const SizedBox(height: 8),
              TextField(controller: key, decoration: const InputDecoration(labelText: 'Publishable key', helperText: 'Public key only. Never a secret or service-role key.')),
              const SizedBox(height: 8),
            ],
          ),
          TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email')),
          const SizedBox(height: 12),
          TextField(controller: password, obscureText: true, decoration: const InputDecoration(labelText: 'Password'), onSubmitted: (_) => go()),
          if (error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
          const SizedBox(height: 16),
          FilledButton(onPressed: busy ? null : go, child: Text(busy ? 'Signing in…' : 'Sign in')),
          const SizedBox(height: 8),
          const Text('Accounts come by invitation from the campus web app at iitf-campus.pages.dev/app/.', style: TextStyle(fontSize: 13)),
          const SizedBox(height: 24),
          TextButton(onPressed: widget.onServerEdition, child: const Text('Use a self-hosted server instead')),
        ])),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------

class CloudHome extends StatefulWidget {
  const CloudHome({super.key});
  @override
  State<CloudHome> createState() => _CloudHomeState();
}

class _CloudHomeState extends State<CloudHome> {
  int tab = 0;
  @override
  Widget build(BuildContext context) {
    final s = CloudScope.of(context).state;
    final tabs = <(String, IconData, Widget)>[
      ('Campus', Icons.park_outlined, const CampusTab()),
      ('Report', Icons.add_comment_outlined, const ReportScreen(embedded: true)),
      if (s.can('issue.resolve')) ('Repairs', Icons.handyman_outlined, const RepairsTab()),
      if (s.can('mission.join') || s.teams.isNotEmpty) ('Missions', Icons.flag_outlined, const MissionsTab()),
      ('Mine', Icons.person_outline, const MineTab()),
    ];
    final i = tab.clamp(0, tabs.length - 1);
    return Scaffold(
      appBar: AppBar(
        title: Text(i == 0 ? s.membership!.orgName : tabs[i].$1, overflow: TextOverflow.ellipsis),
        actions: [
          if (!s.online) const Tooltip(message: 'Offline', child: Padding(padding: EdgeInsets.symmetric(horizontal: 8), child: Icon(Icons.cloud_off))),
          IconButton(
            tooltip: s.unsent > 0 ? '${s.unsent} item(s) waiting to send' : 'Saved on this phone',
            icon: Badge(isLabelVisible: s.unsent > 0, label: Text('${s.unsent}'), child: const Icon(Icons.outbox_outlined)),
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const SyncScreen())),
          ),
          PopupMenuButton<String>(
            tooltip: 'Account',
            onSelected: (v) => v == 'out' ? s.signOut() : s.chooseWorkspace(v),
            itemBuilder: (_) => [
              for (final m in s.memberships) CheckedPopupMenuItem(value: m.orgId, checked: m.orgId == s.membership?.orgId, child: Text(m.orgName)),
              const PopupMenuDivider(),
              const PopupMenuItem(value: 'out', child: Text('Sign out')),
            ],
          ),
        ],
      ),
      body: tabs[i].$3,
      bottomNavigationBar: NavigationBar(selectedIndex: i, onDestinationSelected: (v) => setState(() => tab = v), destinations: [for (final t in tabs) NavigationDestination(icon: Icon(t.$2), label: t.$1)]),
    );
  }
}

// ---------------------------------------------------------------------------
// Campus browser
// ---------------------------------------------------------------------------

class CampusTab extends StatefulWidget {
  const CampusTab({super.key});
  @override
  State<CampusTab> createState() => _CampusTabState();
}

class _CampusTabState extends State<CampusTab> {
  final trail = <Site>[];
  String q = '';

  @override
  Widget build(BuildContext context) {
    final scope = CloudScope.of(context);
    final s = scope.state;
    final here = trail.isEmpty ? null : trail.last;
    final open = openProblemsBelow(s.sites, s.issues);
    final list = q.isNotEmpty ? findPlaces(s.sites, q) : childrenOf(s.sites, here?.id);
    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 16), children: [
        if (s.membership!.isDemo) const _Note(Icons.science_outlined, 'Fictional demo campus. No real people or records.'),
        if (s.loadError != null) _Note(Icons.error_outline, s.loadError!),
        if (!s.online && s.refreshedAt != null) const _Note(Icons.cloud_off, 'Offline. Showing the campus as last loaded; reports are kept on this phone.'),
        Row(children: [
          Expanded(child: TextField(decoration: const InputDecoration(prefixIcon: Icon(Icons.search), labelText: 'Find a room or building'), onChanged: (v) => setState(() => q = v))),
          if (scope.scanner) ...[
            const SizedBox(width: 8),
            IconButton.filledTonal(tooltip: 'Scan a room tag', icon: const Icon(Icons.qr_code_scanner), onPressed: () async {
              final site = await Navigator.push<Site>(context, MaterialPageRoute(builder: (_) => const RoomScanScreen()));
              if (site != null && context.mounted) await Navigator.push(context, MaterialPageRoute(builder: (_) => PlaceScreen(site: site)));
            }),
          ],
        ]),
        const SizedBox(height: 8),
        if (q.isEmpty && trail.isNotEmpty)
          Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
            TextButton(onPressed: () => setState(trail.clear), child: const Text('Campus')),
            for (var k = 0; k < trail.length; k++) ...[
              const Icon(Icons.chevron_right, size: 18),
              TextButton(onPressed: () => setState(() => trail.removeRange(k + 1, trail.length)), child: Text(trail[k].name)),
            ],
          ]),
        if (here != null && q.isEmpty) PlaceHeader(site: here, open: open[here.id] ?? 0),
        if (list.isEmpty) _Empty(Icons.meeting_room_outlined, q.isEmpty ? (here == null ? 'No places yet' : 'Nothing inside ${here.name}') : 'No place matches "$q"',
            q.isEmpty && here == null ? 'A facility manager adds buildings and rooms in the web app. Pull down to refresh.' : ''),
        for (final x in list)
          Card(child: ListTile(
            leading: CircleAvatar(backgroundColor: forest.withOpacity(0.12), child: Icon(_icon(x.kind), color: forest)),
            title: Text(x.name),
            subtitle: Text([kindLabel[x.kind] ?? x.kind, x.code, if (q.isNotEmpty) ancestry(s.sites, x)].where((e) => e.isNotEmpty).join(' · ')),
            trailing: (open[x.id] ?? 0) > 0 ? Chip(label: Text('${open[x.id]} open'), visualDensity: VisualDensity.compact) : null,
            onTap: () {
              if (q.isEmpty && childrenOf(s.sites, x.id).isNotEmpty) {
                setState(() => trail.add(x));
              } else {
                Navigator.push(context, MaterialPageRoute(builder: (_) => PlaceScreen(site: x)));
              }
            },
          )),
      ]),
    );
  }
}

IconData _icon(String kind) => switch (kind) {
      'building' || 'hostel' => Icons.apartment_outlined,
      'lab' => Icons.science_outlined,
      'classroom' => Icons.class_outlined,
      'library' => Icons.local_library_outlined,
      'toilet' => Icons.wc_outlined,
      'canteen' => Icons.restaurant_outlined,
      'outdoor' => Icons.park_outlined,
      'plant' => Icons.bolt_outlined,
      _ => Icons.place_outlined,
    };

/// The current place with its actions (shown at the top of a building's room list).
class PlaceHeader extends StatelessWidget {
  const PlaceHeader({super.key, required this.site, required this.open});
  final Site site;
  final int open;
  @override
  Widget build(BuildContext context) => Card(
        color: forest,
        child: ListTile(
          textColor: Colors.white,
          iconColor: Colors.white,
          title: Text(site.name),
          subtitle: Text('${kindLabel[site.kind]} · ${open == 0 ? 'no open problems' : '$open open problem(s)'}'),
          trailing: const Icon(Icons.arrow_forward),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => PlaceScreen(site: site))),
        ),
      );
}

class RoomScanScreen extends StatefulWidget {
  const RoomScanScreen({super.key});
  @override
  State<RoomScanScreen> createState() => _RoomScanScreenState();
}

class _RoomScanScreenState extends State<RoomScanScreen> {
  final manual = TextEditingController();
  bool done = false;
  void handle(String raw) {
    if (done) return;
    final site = resolvePlaceTag(raw, CloudScope.of(context).state.sites);
    if (site == null) return say(context, 'No place with that tag on this campus.');
    done = true;
    Navigator.pop(context, site);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Scan room tag')),
        body: Column(children: [
          Expanded(child: MobileScanner(onDetect: (cap) {
            final v = cap.barcodes.firstOrNull?.rawValue;
            if (v != null) handle(v);
          })),
          Padding(
            padding: const EdgeInsets.all(16),
            child: Row(children: [
              Expanded(child: TextField(controller: manual, decoration: const InputDecoration(labelText: 'Or type the room code'))),
              const SizedBox(width: 8),
              FilledButton(onPressed: () => handle(manual.text), child: const Text('Go')),
            ]),
          ),
        ]),
      );
}

class PlaceScreen extends StatelessWidget {
  const PlaceScreen({super.key, required this.site});
  final Site site;
  @override
  Widget build(BuildContext context) {
    final s = CloudScope.of(context).state;
    final paths = {for (final x in s.sites) x.id: x.path};
    final here = s.issues.where((i) => (paths[i['site_id']] ?? '').startsWith(site.path) && openStatuses.contains(i['status'])).toList();
    return Scaffold(
      appBar: AppBar(title: Text(site.name)),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(ancestry(s.sites, site), style: Theme.of(context).textTheme.bodySmall),
        Text('${kindLabel[site.kind]} · ${site.code}${site.accessible == false ? ' · not step-free' : ''}${site.essential ? ' · essential' : ''}'),
        const SizedBox(height: 16),
        FilledButton.icon(icon: const Icon(Icons.add_comment_outlined), label: const Text('Report a problem here'),
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ReportScreen(site: site)))),
        const SizedBox(height: 8),
        if (s.can('evidence.confirm'))
          OutlinedButton.icon(icon: const Icon(Icons.speed_outlined), label: const Text('Record a meter reading'),
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ReadingScreen(site: site)))),
        const SizedBox(height: 20),
        Text('Open problems', style: Theme.of(context).textTheme.titleMedium),
        if (here.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('Nothing open here.')),
        for (final i in here) IssueTile(issue: i, place: s.sites.where((x) => x.id == i['site_id']).map((x) => x.name).firstOrNull ?? ''),
      ]),
    );
  }
}

class IssueTile extends StatelessWidget {
  const IssueTile({super.key, required this.issue, required this.place, this.onTap});
  final Map<String, dynamic> issue;
  final String place;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Card(child: ListTile(
        onTap: onTap,
        leading: Icon(issue['priority'] == 'urgent' || issue['priority'] == 'high' ? Icons.priority_high : Icons.build_circle_outlined),
        title: Text('${issue['title']}'),
        subtitle: Text('${categories[issue['category']] ?? issue['category']} · $place · ${statusText[issue['status']] ?? issue['status']}'),
      ));
}

// ---------------------------------------------------------------------------
// Report a problem
// ---------------------------------------------------------------------------

class ReportScreen extends StatefulWidget {
  const ReportScreen({super.key, this.site, this.embedded = false});
  final Site? site;
  final bool embedded;
  @override
  State<ReportScreen> createState() => _ReportScreenState();
}

class _ReportScreenState extends State<ReportScreen> {
  late Site? site = widget.site;
  String category = 'electrical';
  String priority = 'normal';
  bool confidential = false;
  final title = TextEditingController();
  final details = TextEditingController();
  String? photo;
  bool busy = false;

  Future<void> send() async {
    final s = CloudScope.of(context).state;
    if (site == null) return say(context, 'Choose where the problem is.');
    if (title.text.trim().length < 3) return say(context, 'Add a short title (at least 3 characters).');
    setState(() => busy = true);
    try {
      String? photoId;
      if (photo != null) {
        final ev = await prepareEvidence(sourcePath: photo!, pendingDir: s.pendingDir, orgId: s.membership!.orgId, kind: 'photo', siteId: site!.id, label: 'Photo · ${site!.name}');
        await s.enqueue(ev);
        photoId = ev.clientUuid;
      }
      await s.enqueue(recordItem('issues', {
        'id': OfflineQueue.newId(), 'org_id': s.membership!.orgId, 'site_id': site!.id, 'category': category, 'title': title.text.trim(),
        'description': details.text.trim(), 'priority': priority, 'confidential': confidential, 'photo_id': photoId,
      }, '${title.text.trim()} · ${site!.name}', needs: [if (photoId != null) photoId]));
      final msg = await s.sync();
      if (!mounted) return;
      say(context, s.unsent == 0 ? 'Reported. Follow it under Mine.' : 'Saved on this phone. $msg');
      if (widget.embedded) {
        setState(() {
          title.clear();
          details.clear();
          photo = null;
          confidential = false;
        });
      } else {
        Navigator.pop(context);
      }
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final scope = CloudScope.of(context);
    final s = scope.state;
    final body = ListView(padding: const EdgeInsets.all(16), children: [
      Card(child: ListTile(
        leading: const Icon(Icons.place_outlined),
        title: Text(site?.name ?? 'Where is it?'),
        subtitle: Text(site == null ? 'Choose a place' : ancestry(s.sites, site!)),
        trailing: const Icon(Icons.edit_location_alt_outlined),
        onTap: () async {
          final picked = await showModalBottomSheet<Site>(context: context, isScrollControlled: true, builder: (_) => CloudScope(state: s, reader: scope.reader, pick: scope.pick, scanner: scope.scanner, child: const PlacePicker()));
          if (picked != null) setState(() => site = picked);
        },
      )),
      const SizedBox(height: 12),
      Wrap(spacing: 8, runSpacing: 8, children: [for (final e in categories.entries) ChoiceChip(label: Text(e.value), selected: category == e.key, onSelected: (_) => setState(() => category = e.key))]),
      if (category == 'safety') const Padding(padding: EdgeInsets.only(top: 10), child: Text('If someone is in danger, tell staff or call emergency services first.')),
      const SizedBox(height: 12),
      TextField(controller: title, maxLength: 200, decoration: const InputDecoration(labelText: 'What is wrong?')),
      TextField(controller: details, maxLines: 3, maxLength: 2000, decoration: const InputDecoration(labelText: 'Details (optional)')),
      const Text('How urgent?'),
      Wrap(spacing: 8, children: [for (final p in const [('low', 'Can wait'), ('normal', 'Normal'), ('high', 'Today'), ('urgent', 'Now')]) ChoiceChip(label: Text(p.$2), selected: priority == p.$1, onSelected: (_) => setState(() => priority = p.$1))]),
      SwitchListTile(contentPadding: EdgeInsets.zero, value: confidential, onChanged: (v) => setState(() => confidential = v), title: const Text('Keep my name private'),
          subtitle: const Text('Only facility managers will see who reported it.')),
      PhotoField(path: photo, onChanged: (p) => setState(() => photo = p)),
      const SizedBox(height: 16),
      FilledButton.icon(onPressed: busy ? null : send, icon: const Icon(Icons.send_outlined), label: const Text('Send report')),
    ]);
    return widget.embedded ? body : Scaffold(appBar: AppBar(title: const Text('Report a problem')), body: body);
  }
}

class PlacePicker extends StatefulWidget {
  const PlacePicker({super.key});
  @override
  State<PlacePicker> createState() => _PlacePickerState();
}

class _PlacePickerState extends State<PlacePicker> {
  String q = '';
  @override
  Widget build(BuildContext context) {
    final s = CloudScope.of(context).state;
    final list = q.isEmpty ? (s.sites.toList()..sort((a, b) => a.path.compareTo(b.path))).take(60).toList() : findPlaces(s.sites, q);
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
        child: SizedBox(
          height: MediaQuery.of(context).size.height * 0.75,
          child: Column(children: [
            Padding(padding: const EdgeInsets.all(16), child: TextField(autofocus: true, decoration: const InputDecoration(prefixIcon: Icon(Icons.search), labelText: 'Room, building or code'), onChanged: (v) => setState(() => q = v))),
            Expanded(child: ListView(children: [
              for (final x in list) ListTile(title: Text(x.name), subtitle: Text('${kindLabel[x.kind]} · ${x.code}'), onTap: () => Navigator.pop(context, x)),
            ])),
          ]),
        ),
      ),
    );
  }
}

class PhotoField extends StatelessWidget {
  const PhotoField({super.key, required this.path, required this.onChanged, this.label = 'photo'});
  final String? path;
  final ValueChanged<String?> onChanged;
  final String label;
  @override
  Widget build(BuildContext context) {
    final pick = CloudScope.of(context).pick;
    if (path != null) {
      return ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.image_outlined), title: Text('${label[0].toUpperCase()}${label.substring(1)} attached'),
          trailing: IconButton(tooltip: 'Remove $label', icon: const Icon(Icons.close), onPressed: () => onChanged(null)));
    }
    return Row(children: [
      Expanded(child: OutlinedButton.icon(icon: const Icon(Icons.photo_camera_outlined), label: Text('Take $label'), onPressed: () async => onChanged(await pickExplained(context, pick, true)))),
      const SizedBox(width: 8),
      Expanded(child: OutlinedButton.icon(icon: const Icon(Icons.photo_library_outlined), label: const Text('Gallery'), onPressed: () async => onChanged(await pickExplained(context, pick, false)))),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Meter reading (facility staff): photo, on-device text reading, human entry
// ---------------------------------------------------------------------------

class ReadingScreen extends StatefulWidget {
  const ReadingScreen({super.key, required this.site});
  final Site site;
  @override
  State<ReadingScreen> createState() => _ReadingScreenState();
}

class _ReadingScreenState extends State<ReadingScreen> {
  String resource = 'electricity_kwh';
  String quality = 'measured';
  late DateTime month = DateTime(DateTime.now().year, DateTime.now().month - 1);
  final value = TextEditingController();
  final cost = TextEditingController();
  String? photo;
  Suggested? suggested;
  String? text;
  bool reading = false;
  bool checked = false;
  bool busy = false;

  Future<void> read() async {
    setState(() => reading = true);
    try {
      final t = await CloudScope.of(context).reader.read(photo!);
      setState(() {
        text = t;
        suggested = suggestFields(t);
        checked = false;
      });
    } catch (_) {
      if (mounted) say(context, 'Could not read this photo. Type the value instead.');
    } finally {
      if (mounted) setState(() => reading = false);
    }
  }

  void use() {
    final g = suggested!;
    setState(() {
      if (g.resource != null) resource = g.resource!;
      if (g.value != null) value.text = _fmt(g.value!);
      if (g.costInr != null) cost.text = _fmt(g.costInr!);
      if (g.periodStart != null) {
        final d = DateTime.parse(g.periodStart!);
        month = DateTime(d.year, d.month);
      }
    });
  }

  Future<void> save() async {
    final s = CloudScope.of(context).state;
    final (start, end) = monthPeriod(month.year, month.month);
    final v = quality == 'unavailable' ? null : double.tryParse(value.text.trim());
    final c = cost.text.trim().isEmpty ? null : double.tryParse(cost.text.trim());
    if (quality != 'unavailable' && value.text.trim().isNotEmpty && v == null) return say(context, 'The value must be a number.');
    final problem = checkReading(quality: quality, value: v, start: start, end: end, cost: c);
    if (problem != null) return say(context, problem);
    if (suggested != null && !checked) return say(context, 'Tick that you checked the value against the meter or bill.');
    setState(() => busy = true);
    try {
      String? evId;
      if (photo != null) {
        final ev = await prepareEvidence(sourcePath: photo!, pendingDir: s.pendingDir, orgId: s.membership!.orgId, kind: 'meter', siteId: widget.site.id, label: 'Meter photo · ${widget.site.name}',
            ocr: suggested == null ? const {} : {'engine': 'ml-kit-latin-on-device', 'text': (text ?? '').length > 4000 ? text!.substring(0, 4000) : text, 'suggested': suggested!.toJson(), 'checked_by_submitter': checked});
        await s.enqueue(ev);
        evId = ev.clientUuid;
      }
      await s.enqueue(recordItem('readings', {
        'id': OfflineQueue.newId(), 'org_id': s.membership!.orgId, 'site_id': widget.site.id, 'resource': resource, 'period_start': start, 'period_end': end,
        'value': v, 'quality': quality, 'cost_inr': c, 'evidence_id': evId,
      }, '${resources[resource]!.$1} $start · ${widget.site.name}', needs: [if (evId != null) evId]));
      final msg = await s.sync();
      if (!mounted) return;
      say(context, s.unsent == 0 ? 'Reading sent. A verifier checks it before it counts.' : 'Saved on this phone. $msg');
      Navigator.pop(context);
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = suggested;
    final months = [for (var k = 1; k <= 3; k++) DateTime(DateTime.now().year, DateTime.now().month - k)];
    return Scaffold(
      appBar: AppBar(title: Text('Reading · ${widget.site.code}')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(widget.site.name, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [for (final e in resources.entries) ChoiceChip(label: Text(e.value.$1), selected: resource == e.key, onSelected: (_) => setState(() => resource = e.key))]),
        const SizedBox(height: 12),
        Wrap(spacing: 8, children: [for (final m in months) ChoiceChip(label: Text('${_monthName[m.month - 1]} ${m.year}'), selected: month == m, onSelected: (_) => setState(() => month = m))]),
        const SizedBox(height: 12),
        PhotoField(path: photo, label: 'meter photo', onChanged: (p) => setState(() {
              photo = p;
              suggested = null;
              text = null;
              checked = false;
            })),
        if (photo != null && g == null)
          Padding(padding: const EdgeInsets.only(top: 8), child: OutlinedButton.icon(onPressed: reading ? null : read, icon: const Icon(Icons.document_scanner_outlined), label: Text(reading ? 'Reading on this phone…' : 'Read the photo'))),
        if (g != null)
          Card(child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Read from the photo (check before using)', style: TextStyle(fontWeight: FontWeight.w600)),
              if (g.isEmpty) const Text('Nothing recognisable. Type the value from the meter or bill.'),
              if (g.value != null) Text('${resources[g.resource]?.$1 ?? 'Value'}: ${_fmt(g.value!)} ${resources[g.resource]?.$2 ?? ''}'),
              if (g.costInr != null) Text('Amount: ₹${_fmt(g.costInr!)}'),
              if (g.periodStart != null) Text('Period: ${g.periodStart} to ${g.periodEnd ?? '?'}'),
              if (!g.isEmpty) TextButton(onPressed: use, child: const Text('Copy into the form')),
            ]),
          )),
        const SizedBox(height: 12),
        SegmentedButton<String>(segments: const [ButtonSegment(value: 'measured', label: Text('Measured')), ButtonSegment(value: 'estimated', label: Text('Estimated')), ButtonSegment(value: 'unavailable', label: Text('No data'))],
            selected: {quality}, onSelectionChanged: (v) => setState(() => quality = v.first)),
        const SizedBox(height: 12),
        if (quality != 'unavailable')
          TextField(controller: value, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: 'Value', suffixText: resources[resource]!.$2)),
        if (quality == 'unavailable') const Text('Recorded as missing, not as zero.'),
        const SizedBox(height: 12),
        TextField(controller: cost, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Bill amount (optional)', prefixText: '₹ ')),
        if (g != null) CheckboxListTile(contentPadding: EdgeInsets.zero, value: checked, onChanged: (v) => setState(() => checked = v ?? false), title: const Text('I checked the value against the meter or bill')),
        const SizedBox(height: 16),
        FilledButton.icon(onPressed: busy ? null : save, icon: const Icon(Icons.save_outlined), label: const Text('Save reading')),
      ]),
    );
  }
}

const _monthName = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
String _fmt(double v) => v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toString();

// ---------------------------------------------------------------------------
// Repairs (facility staff)
// ---------------------------------------------------------------------------

class RepairsTab extends StatelessWidget {
  const RepairsTab({super.key});
  @override
  Widget build(BuildContext context) {
    final s = CloudScope.of(context).state;
    final mine = s.assignedToMe;
    String place(Map i) => s.sites.where((x) => x.id == i['site_id']).map((x) => x.name).firstOrNull ?? '';
    return RefreshIndicator(
      onRefresh: s.reload,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (mine.isEmpty) const _Empty(Icons.handyman_outlined, 'No repairs assigned to you', 'A facility manager assigns work in the web app.'),
        for (final i in mine) IssueTile(issue: i, place: place(i), onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RepairScreen(issue: i)))),
      ]),
    );
  }
}

class RepairScreen extends StatefulWidget {
  const RepairScreen({super.key, required this.issue});
  final Map<String, dynamic> issue;
  @override
  State<RepairScreen> createState() => _RepairScreenState();
}

class _RepairScreenState extends State<RepairScreen> {
  final note = TextEditingController();
  bool busy = false;
  Future<void> done() async {
    final s = CloudScope.of(context).state;
    if (note.text.trim().length < 10) return say(context, 'Describe what you did (at least 10 characters).');
    setState(() => busy = true);
    try {
      await s.resolve(widget.issue['id'] as String, note.text.trim());
      if (!mounted) return;
      say(context, 'Marked fixed. Someone else checks the repair before it is closed.');
      Navigator.pop(context);
    } on ApiException catch (e) {
      if (mounted) say(context, e.offline ? 'Marking a repair done needs a connection, so the check happens against the latest state. Try again when online.' : e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final i = widget.issue;
    return Scaffold(
      appBar: AppBar(title: const Text('Repair')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text('${i['title']}', style: Theme.of(context).textTheme.titleLarge),
        Text('${categories[i['category']] ?? i['category']} · ${i['priority']}${i['due_at'] != null ? ' · respond by ${'${i['due_at']}'.substring(0, 16).replaceFirst('T', ' ')}' : ''}'),
        const SizedBox(height: 16),
        TextField(controller: note, maxLines: 4, maxLength: 2000, decoration: const InputDecoration(labelText: 'What did you do?')),
        FilledButton.icon(onPressed: busy ? null : done, icon: const Icon(Icons.task_alt), label: const Text('Mark fixed')),
      ]),
    );
  }
}

// ---------------------------------------------------------------------------
// Missions (students)
// ---------------------------------------------------------------------------

class MissionsTab extends StatelessWidget {
  const MissionsTab({super.key});
  @override
  Widget build(BuildContext context) {
    final s = CloudScope.of(context).state;
    return ListView(padding: const EdgeInsets.all(16), children: [
      if (s.teams.isEmpty) const _Empty(Icons.flag_outlined, 'You are not in a mission team yet', 'Join or start a team from the missions page in the web app.'),
      for (final t in s.teams)
        Card(child: ListTile(
          leading: const CircleAvatar(backgroundColor: leaf, child: Icon(Icons.flag_outlined, color: Colors.white)),
          title: Text(t.missionTitle),
          subtitle: Text('Team ${t.name} · ${t.theme} · until ${t.endsOn}'),
          trailing: const Icon(Icons.add_a_photo_outlined),
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => SubmissionScreen(team: t))),
        )),
    ]);
  }
}

class SubmissionScreen extends StatefulWidget {
  const SubmissionScreen({super.key, required this.team});
  final TeamRef team;
  @override
  State<SubmissionScreen> createState() => _SubmissionScreenState();
}

class _SubmissionScreenState extends State<SubmissionScreen> {
  final summary = TextEditingController();
  final measured = TextEditingController();
  final unit = TextEditingController();
  String? photo;
  bool busy = false;

  Future<void> send() async {
    final s = CloudScope.of(context).state;
    if (summary.text.trim().length < 10) return say(context, 'Describe what your team did (at least 10 characters).');
    final m = measured.text.trim().isEmpty ? null : double.tryParse(measured.text.trim());
    if (measured.text.trim().isNotEmpty && m == null) return say(context, 'The measurement must be a number.');
    setState(() => busy = true);
    try {
      String? evId;
      if (photo != null) {
        final ev = await prepareEvidence(sourcePath: photo!, pendingDir: s.pendingDir, orgId: s.membership!.orgId, kind: 'photo', label: 'Mission photo · ${widget.team.name}');
        await s.enqueue(ev);
        evId = ev.clientUuid;
      }
      await s.enqueue(recordItem('submissions', {
        'id': OfflineQueue.newId(), 'org_id': s.membership!.orgId, 'team_id': widget.team.id, 'summary': summary.text.trim(),
        'measured_value': m, 'measured_unit': unit.text.trim(), 'evidence_id': evId,
      }, 'Mission work · ${widget.team.missionTitle}', needs: [if (evId != null) evId]));
      final msg = await s.sync();
      if (!mounted) return;
      say(context, s.unsent == 0 ? 'Sent to your teacher for review.' : 'Saved on this phone. $msg');
      Navigator.pop(context);
    } on ApiException catch (e) {
      if (mounted) say(context, e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(widget.team.missionTitle, overflow: TextOverflow.ellipsis)),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          Text('Team ${widget.team.name}', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 12),
          TextField(controller: summary, maxLines: 4, maxLength: 2000, decoration: const InputDecoration(labelText: 'What did your team do or find?')),
          Row(children: [
            Expanded(flex: 3, child: TextField(controller: measured, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Measurement (optional)'))),
            const SizedBox(width: 8),
            Expanded(flex: 2, child: TextField(controller: unit, decoration: const InputDecoration(labelText: 'Unit'))),
          ]),
          const SizedBox(height: 12),
          const Text('Photos of places and things only. Do not photograph people without their permission.', style: TextStyle(fontSize: 13)),
          const SizedBox(height: 8),
          PhotoField(path: photo, onChanged: (p) => setState(() => photo = p)),
          const SizedBox(height: 16),
          FilledButton.icon(onPressed: busy ? null : send, icon: const Icon(Icons.send_outlined), label: const Text('Submit for review')),
        ]),
      );
}

// ---------------------------------------------------------------------------
// Mine and Sync
// ---------------------------------------------------------------------------

class MineTab extends StatelessWidget {
  const MineTab({super.key});
  @override
  Widget build(BuildContext context) {
    final s = CloudScope.of(context).state;
    String place(Map i) => s.sites.where((x) => x.id == i['site_id']).map((x) => x.name).firstOrNull ?? '';
    return FutureBuilder<List<QueueItem>>(
      future: s.queuedReports(),
      builder: (context, snap) {
        final queued = snap.data ?? const <QueueItem>[];
        final mine = s.reportedByMe;
        return RefreshIndicator(
          onRefresh: s.reload,
          child: ListView(padding: const EdgeInsets.all(16), children: [
            Text('Hello, ${(s.membership!.displayName.isEmpty ? 'there' : s.membership!.displayName.split(' ').first)}', style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 8),
            for (final q in queued) Card(child: ListTile(leading: const Icon(Icons.schedule), title: Text(q.label), subtitle: const Text('On this phone, not sent yet'))),
            if (mine.isEmpty && queued.isEmpty) const _Empty(Icons.inbox_outlined, 'No reports from you yet', 'Problems you report appear here with their progress.'),
            for (final i in mine) IssueTile(issue: i, place: place(i)),
          ]),
        );
      },
    );
  }
}

class SyncScreen extends StatefulWidget {
  const SyncScreen({super.key});
  @override
  State<SyncScreen> createState() => _SyncScreenState();
}

class _SyncScreenState extends State<SyncScreen> {
  @override
  Widget build(BuildContext context) {
    final s = CloudScope.of(context).state;
    final sc = s.scope;
    return Scaffold(
      appBar: AppBar(title: const Text('Saved on this phone')),
      body: sc == null
          ? const SizedBox.shrink()
          : FutureBuilder<(List<QueueItem>, int)>(
              future: (() async => ((await s.queue.all(sc)).where((i) => cloudTables.contains(i.kind)).toList(), await s.queue.heldForOthers(sc)))(),
              builder: (context, snap) {
                final items = snap.data?.$1 ?? const <QueueItem>[];
                final held = snap.data?.$2 ?? 0;
                return ListView(padding: const EdgeInsets.all(16), children: [
                  Text(s.online ? 'Items send automatically. Sending twice never creates duplicates.' : 'Offline. Everything below is kept on this phone.'),
                  const SizedBox(height: 12),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    FilledButton.icon(onPressed: () async {
                      final m = await s.sync();
                      if (!context.mounted) return;
                      say(context, m);
                      setState(() {});
                    }, icon: const Icon(Icons.sync), label: const Text('Send now')),
                    TextButton(onPressed: () async {
                      await s.queue.clearSynced(sc);
                      setState(() {});
                    }, child: const Text('Clear sent')),
                  ]),
                  if (held > 0) Padding(padding: const EdgeInsets.only(top: 12), child: Text('$held item(s) saved by another account or campus are kept and sent only when that account signs in.')),
                  const SizedBox(height: 12),
                  if (items.isEmpty) const _Empty(Icons.inbox_outlined, 'Nothing saved on this phone', 'Work done offline waits here until it is sent.'),
                  for (final i in items.reversed)
                    Card(child: ListTile(
                      leading: Icon(i.status == 'synced' ? Icons.cloud_done_outlined : i.status == 'pending' || i.status == 'syncing' ? Icons.schedule : Icons.error_outline),
                      title: Text(i.label),
                      subtitle: Text('${_queueText[i.status] ?? i.status}${i.error != null && i.status != 'synced' ? ' · ${i.error}' : ''}'),
                    )),
                ]);
              },
            ),
    );
  }
}

const _queueText = {'pending': 'Waiting', 'syncing': 'Sending', 'synced': 'Sent', 'error': 'Not accepted', 'conflict': 'Already recorded', 'blocked': 'Held'};

class _Note extends StatelessWidget {
  const _Note(this.icon, this.text);
  final IconData icon;
  final String text;
  @override
  Widget build(BuildContext context) => Card(color: leaf.withOpacity(0.15), child: ListTile(leading: Icon(icon), title: Text(text)));
}

class _Empty extends StatelessWidget {
  const _Empty(this.icon, this.title, this.body);
  final IconData icon;
  final String title;
  final String body;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 32),
        child: Column(children: [Icon(icon, size: 40, color: forest), const SizedBox(height: 8), Text(title, style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center), if (body.isNotEmpty) Text(body, textAlign: TextAlign.center)]),
      );
}
