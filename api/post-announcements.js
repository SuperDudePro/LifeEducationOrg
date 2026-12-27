import {vercelPostAnnouncements} from '../publisher/announce/vercel-post-announcements.mjs';
import {binding,live,existingServerPolicy} from '../publisher/announce/site-binding.mjs';
const site='LE';
const policy=existingServerPolicy(site,'8411c73d751cf761d883a079b87aa80a2330ac37','c1341ce84167aa7e27923f5fd19f109f78421128','2026-12-27T21:41:29Z');
policy.ownerQualificationUntil='2026-12-27T22:25:00Z';
export default vercelPostAnnouncements({site,policy,binding,live});
