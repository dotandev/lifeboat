/** Turn contract and sponsor error names into sentences anyone can follow. */
const PLAIN: [RegExp, string][] = [
  [/QuantumSignatureRequired/, "Blocked: this needs the paper backup card, and the thief doesn't have it."],
  [/QuantumLocked/, "Blocked: the account is in safe mode for good. Old keys no longer work."],
  [/SpendingLimitExceeded/, "Blocked: that's over today's limit for the everyday key."],
  [/NotEnoughGuardians/, "Not yet: two of the three trusted people have to agree."],
  [/RecoveryNotReady/, "Not yet: the waiting period isn't over."],
  [/OwnerStillActive/, "Not yet: the owner is still active."],
  [/ClassicalHelperAfterQDay/, "Blocked: after the alarm, helpers must use quantum-safe accounts too."],
  [/NoRecovery|NoHeir/, "Nothing to do: that hasn't been set up."],
  [/MissingSignature|ClassicSignatureRequired|WrongClassicScheme|BadWebAuthn|invalid signature/, "Blocked: the signature didn't check out."],
  [/asks the sponsor to authorize/, "Blocked: the sponsor never spends its own money."],
  [/is not a Lifeboat account/, "Blocked: free fees are only for Lifeboat accounts."],
  [/used today's .* free calls|too many new accounts/, "The sponsor's daily free limit is used up. Try again tomorrow."],
];

/** A plain sentence for a technical reason, or null if there's nothing to translate. */
export function plainReason(reason?: string): string | null {
  if (!reason) return null;
  for (const [re, text] of PLAIN) if (re.test(reason)) return text;
  return null;
}

/** HTML for a result's reason: the plain sentence, with the technical one underneath. */
export function reasonHtml(reason: string | undefined, esc: (s: string) => string): string {
  if (!reason) return "";
  const plain = plainReason(reason);
  return plain ? ` · <i>${esc(plain)}</i><small class="tech">${esc(reason)}</small>` : ` · <i>${esc(reason)}</i>`;
}
