// Sends through the Cloudflare Email Service binding. `nuxt dev` prints the message instead (its emulated
// binding sends nothing), and production without the binding refuses, so codes never land in hosted logs.
export async function sendMail(event, { to, subject, text, html }) {
  if (import.meta.dev) return console.log(`\n[weaver mail] To: ${to}\nSubject: ${subject}\n\n${text}\n`);
  const env = event.context.cloudflare?.env;
  if (!env?.EMAIL) throw createError({ statusCode: 503, statusMessage: 'Email sending is not configured.' });
  return env.EMAIL.send({ from: { name: 'Weaver', email: env.EMAIL_FROM || 'weaver@weaver.kreativekorna.com' }, to, subject, text, html });
}
