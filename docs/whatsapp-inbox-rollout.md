# WhatsApp inbox: deployment and smoke test

1. In the Keloke Supabase project, apply `src/sql/whatsapp_inbox_page.sql` first. It adds only a read-only, authenticated RPC and uses the existing table policies.
2. Deploy the dashboard from this branch as a preview with the existing Keloke environment. Sign in with an authorized test/admin account. Open WhatsApp; verify its first page, next page, search by name/number and unread counts. Verify one inbox RPC per load and that retry is visible after a delayed/failed request.
3. Production uses a queue-based webhook and a separate whatsapp-send worker, not the webhook source on main. Do not deploy the repository webhook over production. Reconcile deployed source privately before any worker rollout. On a test number, validate that stock and unreadable messages remain available for manual review and normal text still follows the existing queue.
4. Send a test message to the test inbox with auto replies disabled, then enabled. Verify one private, generic alert in the open/hidden panel, independent of bot replies. The service worker supports Android's notification API with an open panel; web push with the whole panel closed still requires a subscription backend and delivery keys.
5. Promote only after both systems are verified. If needed, roll back the dashboard to its prior build; the additional read-only RPC need not be removed for roll back.

Production guard: the live queue-based webhook has a narrow inbox-preserving gate for stock questions and unreadable content. This branch does not replace that deployed webhook. Closed-panel device delivery still requires a separate opt-in push release.
