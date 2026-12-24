/**
 * Lifeboat SDK: the public surface. Everything a wallet, dapp or watchtower needs.
 *
 *   import { LifeboatAccount, openAccount, quantumAlarm, newBottle } from "./src/index.js";
 *
 * See https://dotandev.github.io/lifeboat/developers/ for a walkthrough.
 */

// Everyday accounts: open, read, pay, configure.
export {
  CardRequired,
  LifeboatAccount,
  STROOPS_PER_XLM,
  accountActivity,
  accountDetails,
  addressFor,
  cardMatches,
  errorReason,
  formatXlm,
  isDeployed,
  mergeActivity,
  needsCard,
  openAccount,
  xlm,
  type AccountDetails,
  type Activity,
  type ActivityPage,
  type Guardians,
  type Heir,
  type LifeboatAccountConfig,
  type PendingRecovery,
} from "./account.js";

// Keys: the everyday key (Ed25519 or a passkey) and the post-quantum Lifeboat card.
export {
  ed25519Signer,
  generateKeys,
  quantumKey,
  quantumKeyFromPhrase,
  recoveryPhrase,
  signQuantum,
  type ClassicSigner,
  type LifeboatKeys,
  type QuantumKey,
} from "./keys.js";
export { browserPasskey, createBrowserPasskey, softwarePasskey, type StoredPasskey } from "./passkey.js";

// Quantum canaries: the public alarm any contract or app can read.
export {
  canaryEvents,
  canaryStatus,
  claimDigest,
  fundCanary,
  nothingUpMySleeveKey,
  quantumAlarm,
  type AlarmCanary,
  type CanaryEvent,
  type QuantumAlarm,
  type CanaryStatus,
  type Scheme,
} from "./canary.js";

// Low-level account client and signing.
export { LIFEBOAT_ERRORS, Mode, explainError, lifeboatSigner, lifeboatStatus, nativeXlm, type LifeboatStatus } from "./lifeboat.js";

// Message in a bottle: send XLM as a link to someone with no account.
export { MAX_NOTE, bottleAddress, bottleKeys, bottleState, claimBottle, decodeBottle, encodeBottle, newBottle, type Bottle, type BottleState } from "./bottle.js";

// Fees paid by someone else, and the standard wallet interface.
export { checkSponsorable, httpSponsor, localSponsor, sponsoredInvoke, SponsorRefused, type Relayer, type SponsorPolicy } from "./sponsor.js";
export { lifeboatWallet, type LifeboatWallet } from "./wallet.js";
export { accountsOpened, createAccountOp, predictAccount } from "./factory.js";
export { NETWORK, VIEWER, contractUrl, fund, scanEvents, txUrl, type TxResult } from "./network.js";
