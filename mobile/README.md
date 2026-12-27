# IITF Campus field app (Flutter)

Opens in the **cloud edition** (Supabase campus workspace); the self-hosted **server edition** (Django API) is one tap away on the sign-in screen. See [../CLOUD.md](../CLOUD.md#field-app-flutter-cloud-edition) for the design, security model and what is not yet verified.

```bash
flutter analyze && flutter test            # 21 tests
flutter build apk --debug                  # debug keys only
flutter build apk --dart-define=SUPABASE_URL=https://<ref>.supabase.co --dart-define=SUPABASE_PUBLISHABLE_KEY=sb_publishable_...   # optional preset (public values)
```

Release signing keys stay outside Git. No signed release has been published.
