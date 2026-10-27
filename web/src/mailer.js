// Sends through the Cloudflare Email Service binding. Local development prints the message instead,
// and anywhere else without the binding refuses, so sign-in codes never land in hosted logs.
export function makeMailer(env, baseURL) {
  return async function send({ to, subject, text, html }) {
    if (env.EMAIL) return env.EMAIL.send({ from: { name: 'Weaver', email: env.EMAIL_FROM }, to, subject, text, html });
    if (new URL(baseURL).hostname !== 'localhost') throw Object.assign(new Error('Email sending is not configured.'), { status: 503 });
    console.log(`\n[weaver mail] To: ${to}\nSubject: ${subject}\n\n${text}\n`);
  };
}
