/**
 * What someone types to confirm deleting their account. Settings won't enable
 * the button until it matches, and app/api/account/delete checks it again, so
 * no stray request can delete an account without it.
 */
export const DELETE_ACCOUNT_CONFIRMATION = "syncv";

/** Surrounding spaces (a keyboard's autocomplete) don't count; case does. */
export const isDeleteAccountConfirmed = (typed) =>
  String(typed ?? "").trim() === DELETE_ACCOUNT_CONFIRMATION;
