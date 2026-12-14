/** UI-preview stub for firebase/auth. */
export const onIdTokenChanged = (auth: any, cb: (u: any) => void) => { setTimeout(() => cb(auth.currentUser), 0); return () => {}; };
export const signOut = async () => {};
export const signInWithPopup = async () => { throw new Error('Disabled in UI preview'); };
export type User = any;
