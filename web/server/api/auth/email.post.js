import { issueLoginCode, normalEmail, validEmail } from '../../utils/auth.js';
import { useDb } from '../../utils/db.js';
import { sendMail } from '../../utils/mail.js';

export default defineEventHandler(async (event) => {
  const email = normalEmail((await readBody(event).catch(() => null))?.email);
  if (!validEmail(email)) throw createError({ statusCode: 400, statusMessage: 'Enter a valid email address' });
  const issued = await issueLoginCode(await useDb(event), email);
  // A second request inside a minute sends nothing; the reply is the same so it can't be used to probe.
  if (issued) {
    const link = `${useRuntimeConfig(event).public.siteUrl.replace(/\/$/, '')}/signin#t=${issued.token}`;
    const origin = getRequestURL(event).origin, url = import.meta.dev ? link.replace(/^https?:\/\/[^/]+/, origin) : link;
    await sendMail(event, { to: email, subject: `Your Weaver sign-in code: ${issued.code}`,
      text: `Sign in to Weaver:\n${url}\n\nOr enter this code: ${issued.code}\n\nThe link and code expire in 15 minutes. If you didn't ask for this, ignore this email.`,
      html: `<p><a href="${url}">Sign in to Weaver</a></p><p>Or enter this code: <strong style="font-size:20px;letter-spacing:3px">${issued.code}</strong></p><p>The link and code expire in 15 minutes. If you didn't ask for this, ignore this email.</p>` });
  }
  return { ok: true };
});
