import {vercelPostAnnouncements} from '../publisher/announce/vercel-post-announcements.mjs';
import {binding,live,existingServerPolicy} from '../publisher/announce/site-binding.mjs';
const site='LE';
const policy=existingServerPolicy(site,'91bbcf93553c59cf711c6233c1be13339752ae3c','c1341ce84167aa7e27923f5fd19f109f78421128','2026-12-27T21:41:29Z');
export default vercelPostAnnouncements({site,policy,binding,live});
