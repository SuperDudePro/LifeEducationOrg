import {vercelPostAnnouncements} from '../publisher/announce/vercel-post-announcements.mjs';
import {binding,live,existingServerPolicy} from '../publisher/announce/site-binding.mjs';
const site='LE';
const policy=existingServerPolicy(site,'19d89ba7ef9470394033881311035fbc33eb61db','c1341ce84167aa7e27923f5fd19f109f78421128','2026-12-27T21:41:29Z');
export default vercelPostAnnouncements({site,policy,binding,live});
