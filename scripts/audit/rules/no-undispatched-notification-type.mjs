import { rel } from './_shared.mjs';

export default {
  id: 'no-undispatched-notification-type',
  why: 'Every notification type in NotifType union must have an explicit dispatch branch in queueNotification.',
  run: (files) => {
    const hits = [];
    const notifFile = files.find(({ file }) => rel(file) === 'artifacts/api-server/src/lib/notifications.ts');
    if (!notifFile) return hits;
    const { file, text } = notifFile;
    const r = rel(file);

    const typeMatch = /type\s+NotifType\s*=\s*([^;]+);/.exec(text);
    if (!typeMatch) {
      hits.push({ file: r, line: 0, text: 'Could not find NotifType definition in notifications.ts' });
      return hits;
    }
    const rawTypes = [...typeMatch[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
    for (const t of rawTypes) {
      const handled = text.includes(`"${t}"`) && (text.includes(`type === "${t}"`) || text.includes(`case "${t}"`));
      if (!handled) {
        hits.push({ file: r, line: 0, text: `Notification type "${t}" has no dispatch branch in queueNotification` });
      }
    }
    return hits;
  },
};
