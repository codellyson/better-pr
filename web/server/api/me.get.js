import { currentUser } from '../utils/session.js';

export default defineEventHandler(async (event) => {
  const user = await currentUser(event);
  return { user: user ? { email: user.email } : null };
});
