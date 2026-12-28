import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:iitf_campus/cloud/cloud_api.dart';
import 'package:iitf_campus/cloud/cloud_app.dart';
import 'package:iitf_campus/cloud/cloud_screens.dart';
import 'package:iitf_campus/cloud/cloud_sync.dart';
import 'package:iitf_campus/cloud/field.dart';
import 'package:iitf_campus/cloud/ocr_device.dart';
import 'package:iitf_campus/queue.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'fake_supabase.dart';

class FakeReader implements TextReader {
  FakeReader(this.text);
  final String text;
  @override
  Future<String> read(String imagePath) async => text;
}

const bill = 'Riverbend Power (fictional)\nMeter No: RB-55120\nBilling period 01/11/2026 to 30/11/2026\nUnits consumed 3,940 kWh\nAmount payable Rs. 37,412.00';

String jwt(Map<String, dynamic> p) => 'h.${base64Url.encode(utf8.encode(jsonEncode(p))).replaceAll('=', '')}.s';

Future<void> settle(WidgetTester t, [int rounds = 40]) async {
  for (var i = 0; i < rounds; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
    await t.pump(const Duration(milliseconds: 50));
  }
}

Future<void> tapText(WidgetTester t, String text) async {
  final f = find.text(text);
  for (var i = 0; i < 20 && f.evaluate().isEmpty; i++) {
    await t.drag(find.byType(Scrollable).last, const Offset(0, -300));
    await t.pump();
  }
  ScaffoldMessenger.maybeOf(t.element(f.first))?.removeCurrentSnackBar();
  await t.pump();
  await t.ensureVisible(f.first);
  await t.tap(f.first);
  await settle(t);
}

Future<(FakeSupabase, OfflineQueue)> boot(WidgetTester t, String email) async {
  t.view.physicalSize = const Size(1080, 2400);
  t.view.devicePixelRatio = 3;
  addTearDown(t.view.reset);
  SharedPreferences.setMockInitialValues({'cloud_url': projectUrl, 'cloud_key': publishableKey});
  final fake = FakeSupabase();
  final (q, photo, pending) = (await t.runAsync(() async {
    final dir = await Directory.systemTemp.createTemp('w');
    final img = File('${dir.path}/meter.jpg')..writeAsBytesSync([0xff, 0xd8, 0xff, 0xe0, 3, 1]);
    return (await OfflineQueue.open(path: '${dir.path}/q.db', factory: databaseFactoryFfi), img.path, '${dir.path}/pending');
  }))!;
  await t.pumpWidget(CloudRoot(queue: q, pendingDir: pending, onServerEdition: () {}, reader: FakeReader(bill), pick: (_) async => photo, watchConnectivity: false,
      apiFactory: (u, k) => CloudApi(url: u, key: k, client: fake.client(), store: MemorySessionStore())));
  await settle(t, 10);
  await t.enterText(find.widgetWithText(TextField, 'Email'), email);
  await t.enterText(find.widgetWithText(TextField, 'Password'), 'pw');
  await t.ensureVisible(find.widgetWithText(FilledButton, 'Sign in'));
  await t.pump();
  await t.tap(find.widgetWithText(FilledButton, 'Sign in'));
  await settle(t);
  return (fake, q);
}

void main() {
  sqfliteFfiInit();

  group('campus logic', () {
    final sites = [
      const Site(id: 'c', parentId: null, kind: 'campus', name: 'Campus', code: 'RB', path: 'RB/'),
      const Site(id: 'b', parentId: 'c', kind: 'building', name: 'Science Block', code: 'SCI', path: 'RB/SCI/'),
      const Site(id: 'l', parentId: 'b', kind: 'lab', name: 'Chemistry Lab 2', code: 'SCI-L2', path: 'RB/SCI/SCI-L2/'),
      const Site(id: 'x', parentId: 'c', kind: 'library', name: 'Library', code: 'LIB', path: 'RB/LIB/'),
    ];

    test('the place tree and open problems roll up to buildings', () {
      expect(childrenOf(sites, null).map((s) => s.code), ['RB']);
      expect(childrenOf(sites, 'c').map((s) => s.code), ['LIB', 'SCI']);
      expect(ancestry(sites, sites[2]), 'Campus › Science Block');
      final open = openProblemsBelow(sites, [
        {'site_id': 'l', 'status': 'assigned'}, {'site_id': 'l', 'status': 'verified'}, {'site_id': 'x', 'status': 'reported'},
      ]);
      expect(open, {'c': 2, 'b': 1, 'l': 1, 'x': 1});
      expect(findPlaces(sites, 'sci-l').single.name, 'Chemistry Lab 2');
    });

    test('readings follow the table rules: missing is not zero, at most 92 days', () {
      final (s, e) = monthPeriod(2026, 2);
      expect((s, e), ('2026-02-01', '2026-02-28'));
      expect(checkReading(quality: 'measured', value: 10, start: s, end: e), isNull);
      expect(checkReading(quality: 'unavailable', value: null, start: s, end: e), isNull);
      expect(checkReading(quality: 'unavailable', value: 0, start: s, end: e), isNotNull);
      expect(checkReading(quality: 'measured', value: null, start: s, end: e), isNotNull);
      expect(checkReading(quality: 'measured', value: -1, start: s, end: e), isNotNull);
      expect(checkReading(quality: 'measured', value: 1, start: '2026-01-01', end: '2026-06-01'), contains('92'));
    });

    test('bill text gives the same suggestions as the web app', () {
      final g = suggestFields(bill);
      expect((g.resource, g.value, g.costInr, g.periodStart, g.periodEnd, g.meter), ('electricity_kwh', 3940.0, 37412.0, '2026-11-01', '2026-11-30', 'RB-55120'));
    });

    test('only publishable keys and project addresses are accepted; tags never open links', () {
      expect(checkPublishableKey('sb_secret_x'), contains('secret'));
      expect(checkPublishableKey(jwt({'role': 'service_role'})), isNotNull);
      expect(checkPublishableKey(jwt({'role': 'anon'})), isNull);
      expect(checkCloudUrl('https://example.org'), isNotNull);
      expect(resolvePlaceTag('IITF:sci-l2', sites)?.id, 'l');
      expect(resolvePlaceTag('https://x.test/SCI-L2', sites), isNull);
    });
  });

  group('cloud sync', () {
    Future<(FakeSupabase, CloudApi, QueueScope, OfflineQueue, String)> setup(String email) async {
      final fake = FakeSupabase();
      final api = CloudApi(url: projectUrl, key: publishableKey, client: fake.client(), store: MemorySessionStore());
      await api.signIn(email, 'pw');
      final dir = await Directory.systemTemp.createTemp('s');
      final q = await OfflineQueue.open(path: '${dir.path}/q.db', factory: databaseFactoryFfi);
      return (fake, api, QueueScope(user: api.session!.userId, org: org, server: projectUrl), q, dir.path);
    }

    test('a problem with a photo is sent photo first, once, even when retried', () async {
      final (fake, api, scope, q, dir) = await setup('priya@example.test');
      final img = File('$dir/a.jpg')..writeAsBytesSync([0xff, 0xd8, 9]);
      final ev = await prepareEvidence(sourcePath: img.path, pendingDir: '$dir/p', orgId: org, kind: 'photo', siteId: 'chem2', label: 'Photo');
      expect(ev.payload['site_id'], 'chem2');
      await q.add(ev, scope);
      final issue = recordItem('issues', {'id': OfflineQueue.newId(), 'org_id': org, 'site_id': 'chem2', 'category': 'water', 'title': 'Tap leaks', 'confidential': true, 'photo_id': ev.clientUuid}, 'Tap', needs: [ev.clientUuid]);
      await q.add(issue, scope);
      fake.offline = true;
      await CloudSyncer(q, api).flush(scope);
      fake.offline = false;
      expect(await CloudSyncer(q, api).flush(scope), (synced: 2, failed: 0));
      expect(fake.inserts, ['evidence:${ev.clientUuid}', 'issues:${issue.clientUuid}']);
      final stored = fake.rows['issues']!.last;
      expect(stored['confidential'], isTrue);
      expect(stored['reporter'], 'u-priya', reason: 'the database sets the reporter, never the phone');
    });

    test('a second reading for the same place, resource and month is kept as already recorded', () async {
      final (fake, api, scope, q, _) = await setup('imran@example.test');
      Map<String, dynamic> r() => {'id': OfflineQueue.newId(), 'org_id': org, 'site_id': 'chem2', 'resource': 'electricity_kwh', 'period_start': '2026-11-01', 'period_end': '2026-11-30', 'value': 10.0, 'quality': 'measured'};
      await q.add(recordItem('readings', r(), 'A'), scope);
      await q.add(recordItem('readings', r(), 'B'), scope);
      expect(await CloudSyncer(q, api).flush(scope), (synced: 1, failed: 1));
      final b = (await q.all(scope)).firstWhere((i) => i.label == 'B');
      expect((b.status, b.error), ('conflict', 'This place already has a reading for that resource and period.'));
    });

    test('a student cannot record readings: the server refuses and the phone keeps the reason', () async {
      final (fake, api, scope, q, _) = await setup('priya@example.test');
      await q.add(recordItem('readings', {'id': OfflineQueue.newId(), 'org_id': org, 'site_id': 'lib', 'resource': 'water_kl', 'period_start': '2026-11-01', 'period_end': '2026-11-30', 'value': 1.0, 'quality': 'measured'}, 'R'), scope);
      await CloudSyncer(q, api).flush(scope);
      final it = (await q.all(scope)).single;
      expect(it.status, 'error');
      expect(it.error, contains('row-level security'));
      expect(fake.rows['readings'], isEmpty);
    });
  });

  testWidgets('a student reports a problem from the place tree, privately, with a photo', (t) async {
    final (fake, _) = await boot(t, 'priya@example.test');
    expect(find.widgetWithText(NavigationDestination, 'Repairs'), findsNothing);
    expect(find.widgetWithText(NavigationDestination, 'Missions'), findsOneWidget);
    await tapText(t, 'Riverbend Institute');
    await tapText(t, 'Science Block');
    expect(find.text('1 open'), findsWidgets);
    await tapText(t, 'Chemistry Lab 2');
    expect(find.text('Fume hood light flickers'), findsOneWidget);
    expect(find.text('Record a meter reading'), findsNothing, reason: 'students cannot record readings');
    await tapText(t, 'Report a problem here');
    await tapText(t, 'Water leak');
    await t.enterText(find.widgetWithText(TextField, 'What is wrong?'), 'Eyewash tap drips');
    await tapText(t, 'Keep my name private');
    await tapText(t, 'Take photo');
    await tapText(t, 'Send report');
    final issue = fake.rows['issues']!.last;
    expect((issue['site_id'], issue['category'], issue['confidential']), ('chem2', 'water', true));
    expect(issue['photo_id'], fake.rows['evidence']!.single['id']);
  });

  testWidgets('without an account, the on-phone demo campus opens and a report syncs to it', (t) async {
    t.view.physicalSize = const Size(1080, 2400);
    t.view.devicePixelRatio = 3;
    addTearDown(t.view.reset);
    SharedPreferences.setMockInitialValues({});
    final real = FakeSupabase();
    final (q, photo, pending) = (await t.runAsync(() async {
      final dir = await Directory.systemTemp.createTemp('w');
      final img = File('${dir.path}/p.jpg')..writeAsBytesSync([0xff, 0xd8, 0xff, 0xe0, 3, 2]);
      return (await OfflineQueue.open(path: '${dir.path}/q.db', factory: databaseFactoryFfi), img.path, '${dir.path}/pending');
    }))!;
    await t.pumpWidget(CloudRoot(queue: q, pendingDir: pending, onServerEdition: () {}, reader: FakeReader(bill), pick: (_) async => photo, watchConnectivity: false,
        apiFactory: (u, k) => CloudApi(url: u, key: k, client: real.client(), store: MemorySessionStore())));
    await settle(t, 10);
    expect(find.text('Try the fictional demo'), findsOneWidget);
    await tapText(t, 'Priya · Student');
    expect(find.text('Fictional demo campus. No real people or records.'), findsOneWidget);
    await tapText(t, 'Riverbend Institute');
    await tapText(t, 'Science Block');
    await tapText(t, 'Chemistry Lab 2');
    await tapText(t, 'Report a problem here');
    await tapText(t, 'Water leak');
    await t.enterText(find.widgetWithText(TextField, 'What is wrong?'), 'Tap drips');
    await tapText(t, 'Send report');
    final unsent = await t.runAsync(() => q.unsent(const QueueScope(user: 'u-priya', org: org, server: demoUrl)));
    expect(unsent, isEmpty);
    expect(real.requests, 0, reason: 'the demo never uses the configured workspace client');
    expect((await SharedPreferences.getInstance()).getString('cloud_url'), isNull);
  });

  testWidgets('a student sends mission work for their team', (t) async {
    final (fake, _) = await boot(t, 'priya@example.test');
    await tapText(t, 'Missions');
    await tapText(t, 'Switch-off audit');
    await t.enterText(find.widgetWithText(TextField, 'What did your team do or find?'), 'Counted 14 lights left on after 6 pm in Block A');
    await t.enterText(find.widgetWithText(TextField, 'Measurement (optional)'), '14');
    await t.enterText(find.widgetWithText(TextField, 'Unit'), 'lights');
    await tapText(t, 'Submit for review');
    final s = fake.rows['submissions']!.single;
    expect((s['team_id'], s['measured_value'], s['measured_unit']), ('t1', 14, 'lights'));
  });

  testWidgets('facility staff: a meter reading read from the photo needs a person to confirm it; repairs resolve online', (t) async {
    final (fake, _) = await boot(t, 'imran@example.test');
    await tapText(t, 'Riverbend Institute');
    await tapText(t, 'Science Block');
    await tapText(t, 'Chemistry Lab 2');
    await tapText(t, 'Record a meter reading');
    await tapText(t, 'Take meter photo');
    await tapText(t, 'Read the photo');
    expect(find.text('Electricity: 3940 kWh'), findsOneWidget);
    await tapText(t, 'Copy into the form');
    await tapText(t, 'Save reading');
    expect(find.text('Tick that you checked the value against the meter or bill.'), findsOneWidget);
    await tapText(t, 'I checked the value against the meter or bill');
    await tapText(t, 'Save reading');
    final r = fake.rows['readings']!.single;
    expect((r['site_id'], r['resource'], r['value'], r['period_start'], r['period_end'], r['cost_inr']), ('chem2', 'electricity_kwh', 3940, '2026-11-01', '2026-11-30', 37412));
    expect(r['evidence_id'], fake.rows['evidence']!.single['id']);

    await t.pageBack(); // the reading screen closed itself; leave the place screen
    await settle(t, 10);
    await tapText(t, 'Repairs');
    await tapText(t, 'Fume hood light flickers');
    fake.offline = true;
    await t.enterText(find.widgetWithText(TextField, 'What did you do?'), 'Replaced the starter and tube');
    await tapText(t, 'Mark fixed');
    expect(find.textContaining('needs a connection'), findsOneWidget);
    expect(fake.rpcs, isEmpty);
    fake.offline = false;
    await tapText(t, 'Mark fixed');
    expect(fake.rpcs, ['resolve_issue:i1']);
  });

  testWidgets('finance sees the campus but no repair or mission tabs', (t) async {
    await boot(t, 'neha@example.test');
    expect(find.widgetWithText(NavigationDestination, 'Campus'), findsOneWidget);
    expect(find.widgetWithText(NavigationDestination, 'Repairs'), findsNothing);
    expect(find.widgetWithText(NavigationDestination, 'Missions'), findsNothing);
    await tapText(t, 'Mine');
    expect(find.text('No reports from you yet'), findsOneWidget);
  });

  testWidgets('a refused camera permission is explained, not silent', (t) async {
    String? got = 'unchanged';
    await t.pumpWidget(MaterialApp(home: Scaffold(body: Builder(builder: (context) => TextButton(
        onPressed: () async => got = await pickExplained(context, (_) async => throw PlatformException(code: 'camera_access_denied'), true),
        child: const Text('go'))))));
    await t.tap(find.text('go'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 300));
    expect(got, isNull);
    expect(find.textContaining('Camera access is off for IITF Campus'), findsOneWidget);
  });
}

