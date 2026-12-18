import { ConnectionProvider, WalletProvider, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, WalletMultiButton, useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useCallback, useEffect, useMemo, useRef, useState, type FC, type FormEvent, type ReactNode } from "react";
import {
  activityHeadline,
  activityItems,
  activityLatestLine,
  claimRowStatusLabel,
  shortPk,
  type ActivityEvent,
  type ActivityItem,
} from "./lib/activity";
import { claimCsvFilename, downloadCsv, toClaimCsv } from "./lib/claimCsv";
import { groupRowsByStakeAccOrder, sendClaimBatches } from "./lib/claim";
import { canUndelegate, canWithdraw, exitStatusLabel, positionExitKind } from "./lib/exit";
import { sendUndelegate, sendWithdraw, type ExitAction, type ExitProgress } from "./lib/exitTx";
import {
  lookupParseNotices,
  parseLookupAddresses,
  readAddressParam,
  replaceAddressSearchParam,
} from "./lib/addressQuery";
import {
  claimableHeadlineMeta,
  dropClaimedRows,
  epochRowKey,
  groupReadyTotals,
  isLookupGroupBusy,
  lookupRunSummary,
  walletAddressAfterPkChange,
} from "./lib/lookupUi";
import { INITIAL_BATCH_SIZE } from "./lib/constants";
import { MaintainerLinks } from "./MaintainerLinks";
import { TipDev } from "./TipDev";
import { ellipsisPk, isUnnamedOperator, operatorCardLabel } from "./lib/operatorLabel";
import { lookupClaimable, refreshPositionExit } from "./lib/positions";
import { clearCachedProofs } from "./lib/proofCache";
import type { ClaimableRow, LookupProgress, PositionShell } from "./lib/types";
import { formatArx, lamportsToSol } from "./lib/types";
import "@solana/wallet-adapter-react-ui/styles.css";

/** Vite `/rpc` proxy. Must be absolute — web3.js rejects `/rpc`. Never `VITE_RPC_URL`. */
const RPC = `${typeof window !== "undefined" ? window.location.origin : "http://localhost:5173"}/rpc`;

/** Survives StrictMode remount so `/?address=` lookup is not issued twice. */
let deepLinkLookupStarted = false;

function activityItemKey(item: ActivityItem): string {
  switch (item.kind) {
    case "claim":
      return `claim:${item.stakeOffset.toString()}:${item.epoch.toString()}`;
    case "exit":
      return `exit:${item.signature}:${item.action}`;
    default: {
      const _exhaustive: never = item;
      return String(_exhaustive);
    }
  }
}

function ActivityRow({ item }: { item: ActivityItem }) {
  switch (item.kind) {
    case "claim": {
      const statusClass =
        item.status === "claimed" ? "ok" : item.status === "error" ? "bad" : "activity-status";
      return (
        <li>
          <span>
            {item.operatorName} · {shortPk(item.delegatedStakeAcc)} · Epoch {item.epoch.toString()}
          </span>
          <span className={statusClass}>{claimRowStatusLabel(item)}</span>
          {item.signature ? (
            <a href={`https://solscan.io/tx/${item.signature}`} target="_blank" rel="noreferrer">
              View
            </a>
          ) : (
            <span />
          )}
        </li>
      );
    }
    case "exit": {
      let actionLabel: string;
      switch (item.action) {
        case "undelegate":
          actionLabel = "Undelegate";
          break;
        case "withdraw":
          actionLabel = "Withdraw";
          break;
        default: {
          const _exhaustive: never = item.action;
          actionLabel = String(_exhaustive);
        }
      }
      return (
        <li>
          <span>
            {item.operatorName} · {shortPk(item.delegatedStakeAcc)} · {actionLabel}
          </span>
          <span className="ok">Done</span>
          <a href={`https://solscan.io/tx/${item.signature}`} target="_blank" rel="noreferrer">
            View
          </a>
        </li>
      );
    }
    default: {
      const _exhaustive: never = item;
      return <li>{String(_exhaustive)}</li>;
    }
  }
}

function ActivityStrip({
  events,
  claiming,
  lookupAddress,
  operatorPrimaryByStakeAcc,
}: {
  events: ActivityEvent[];
  claiming: boolean;
  lookupAddress: string;
  operatorPrimaryByStakeAcc: ReadonlyMap<string, string>;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!claiming && events.length === 0) return null;
  const last = events.at(-1);
  const items = activityItems(events);
  const headline = activityHeadline(events, claiming);
  const latest = activityLatestLine(items);
  const claimCount = items.filter((x) => x.kind === "claim").length;
  const onExportCsv = () => {
    if (claimCount === 0) return;
    downloadCsv(
      claimCsvFilename(lookupAddress),
      toClaimCsv(items, { operatorPrimaryByStakeAcc }),
    );
  };
  return (
    <section className="activity" aria-live="polite">
      <button
        type="button"
        className="activity-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <div className="activity-headline">{headline || "Activity"}</div>
        {latest ? <p className="activity-muted">{latest}</p> : null}
        <span className="activity-expand">{expanded ? "Hide" : `Show all (${items.length})`}</span>
      </button>
      {last?.kind === "fitting" ? <p className="activity-muted">Fitting transaction size…</p> : null}
      {last?.kind === "approve" ? (
        <p className="activity-muted">
          Wallet signed every claim tx. We submit those signed txs now, then wait for each to land.
        </p>
      ) : null}
      {expanded ? (
        <>
          <div className="activity-export">
            <button type="button" className="ghost" disabled={claimCount === 0} onClick={onExportCsv}>
              Export CSV
            </button>
          </div>
          <ul className="activity-list">
            {items.map((item) => (
              <ActivityRow key={activityItemKey(item)} item={item} />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

type PosSummary = {
  acc: string;
  operator: string;
  stake: bigint;
  epochs: number;
  sol: bigint;
  rows: ClaimableRow[];
  shell: PositionShell;
};

type AddressLookupState = {
  address: string;
  shells: PositionShell[] | null;
  rows: ClaimableRow[];
  error: string | null;
  /** True until `lookupClaimable` for this address resolves or throws. */
  lookupPending: boolean;
};

function positionsFromLookup(lookup: AddressLookupState): PosSummary[] {
  return (lookup.shells ?? []).map((s) => {
    const list = lookup.rows.filter((x) => x.delegatedStakeAcc === s.delegatedStakeAcc);
    const readyHere = list.filter((x) => x.status === "proof-ready");
    return {
      acc: s.delegatedStakeAcc,
      operator: s.operatorName,
      stake: s.stakeBaseUnits,
      epochs: readyHere.length,
      sol: readyHere.reduce((sum, x) => sum + x.amountLamports, 0n),
      rows: list,
      shell: s,
    } satisfies PosSummary;
  });
}

function AddressHeading({
  address,
  claimableLamports,
  epochs,
}: {
  address: string;
  claimableLamports: bigint;
  epochs: number;
}) {
  const [copied, setCopied] = useState(false);
  const onCopy = () => {
    void navigator.clipboard.writeText(address).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };
  return (
    <div className="addr-head">
      <div className="addr-label" title={address}>
        {ellipsisPk(address)}
      </div>
      <button
        type="button"
        className="pos-pk-copy"
        title={address}
        onClick={onCopy}
        aria-label={copied ? "Copied lookup address" : "Copy lookup address"}
      >
        {copied ? "Copied" : "Copy"}
      </button>
      <div className="addr-total">
        {lamportsToSol(claimableLamports)} SOL · {epochs} epochs
      </div>
    </div>
  );
}

function ProofTable({
  rows,
  busy,
}: {
  rows: ClaimableRow[];
  busy: boolean;
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Epoch</th>
            <th>Amount (SOL)</th>
            <th>Proof</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={3}>{busy ? "Waiting for first proof…" : "No epochs"}</td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={`${r.stakeOffset}-${r.epoch.toString()}-${r.status}`}>
                <td>{r.epoch.toString()}</td>
                <td>{lamportsToSol(r.amountLamports)}</td>
                <td className={r.status === "proof-ready" ? "ok" : "bad"}>
                  {r.status === "proof-ready" ? "proof-ready" : r.error ?? "error"}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function OperatorHeading({
  name,
  primary,
}: {
  name: string;
  primary: string;
}) {
  const [copied, setCopied] = useState(false);
  const unnamed = isUnnamedOperator(name) && primary.length > 0;
  const label = operatorCardLabel(name, primary);
  const canCopy = primary.length > 0;

  const onCopy = () => {
    void navigator.clipboard.writeText(primary).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <div className="pos-title-row">
      <div className={unnamed ? "pos-title pos-title--pk" : "pos-title"} title={unnamed ? primary : undefined}>
        {label}
      </div>
      {canCopy ? (
        <button
          type="button"
          className="pos-pk-copy"
          title={primary}
          onClick={onCopy}
          aria-label={copied ? "Copied primary address" : "Copy primary address"}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      ) : null}
    </div>
  );
}

function PositionBlock({
  p,
  busy,
  packSize,
  currentEpoch,
  walletPk,
  onClaim,
  onUndelegate,
  onWithdraw,
}: {
  p: PosSummary;
  busy: boolean;
  packSize: number;
  currentEpoch: bigint | null;
  walletPk: string | null;
  onClaim: (slice: ClaimableRow[]) => void;
  onUndelegate: (shell: PositionShell) => void;
  onWithdraw: (shell: PositionShell) => void;
}) {
  const readyHere = p.rows.filter((r) => r.status === "proof-ready");
  const nextN = Math.min(packSize, readyHere.length);
  const epoch = currentEpoch ?? 0n;
  const kind = positionExitKind(p.shell.deactivationEpoch, epoch);
  const walletIsWithdrawalAuthority =
    !!walletPk &&
    p.shell.isWithdrawalAuthority &&
    walletPk === p.shell.withdrawalAuthority;
  const undelegateOk = canUndelegate({
    kind,
    proofReadyCount: readyHere.length,
    hasPrimaryStake: p.shell.primaryStake.length > 0,
    walletIsWithdrawalAuthority,
  });
  const withdrawOk = canWithdraw({
    kind,
    proofReadyCount: readyHere.length,
    walletIsWithdrawalAuthority,
    hasPrimaryStake: p.shell.primaryStake.length > 0,
    hasDelegationOwner: p.shell.delegationAuthority.length > 0,
  });
  const statusText = exitStatusLabel(kind, p.shell.deactivationEpoch);
  return (
    <section className="pos-block">
      <div className="pos-row">
        <div className="pos-copy">
          <div className="stat-label">Position</div>
          <OperatorHeading name={p.operator} primary={p.shell.primaryStake} />
          <div className="stat-value sm">{formatArx(p.stake)} ARX</div>
          <div className="stat-hint">{p.epochs} epochs · {lamportsToSol(p.sol)} SOL</div>
          <div className="stat-hint mono" title={p.acc}>{shortPk(p.acc)}</div>
          <div className={kind === "ready" ? "pos-status ready" : "pos-status"}>{statusText}</div>
        </div>
        <div className="pos-actions">
          <button
            type="button"
            className="primary"
            disabled={busy || readyHere.length === 0}
            onClick={() => onClaim(readyHere)}
          >
            Claim all
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy || readyHere.length === 0}
            onClick={() => onClaim(readyHere.slice(0, nextN))}
          >
            Claim next {nextN}
          </button>
          <button
            type="button"
            className="ghost"
            disabled={busy || !undelegateOk}
            onClick={() => onUndelegate(p.shell)}
          >
            Undelegate
          </button>
          <button
            type="button"
            className="ghost"
            disabled={busy || !withdrawOk}
            onClick={() => onWithdraw(p.shell)}
          >
            Withdraw ARX
          </button>
        </div>
      </div>
      <ProofTable rows={p.rows} busy={busy && p.rows.length === 0} />
    </section>
  );
}

function BrandMark() {
  return (
    <img
      className="brand-mark"
      src="/arcium-logomark.svg"
      width={36}
      height={36}
      alt=""
    />
  );
}

function AppChrome() {
  return (
    <header className="app-header">
      <div className="brand">
        <BrandMark />
        <h1>Arcium Batch Claim</h1>
        <BrandMark />
      </div>
      <p className="lede">
        Leftover rewards, one or more addresses, claim per position. Unofficial helper until official
        claim-all ships.
      </p>
    </header>
  );
}

const FAQ_ITEMS: { q: string; a: string }[] = [
  {
    q: "Why does my wallet show a negative SOL change after a claim?",
    a: "Wallet “balance change” is usually net SOL, not reward-only: leftover SOL in minus the Solana network fee out. This site takes no fee. Each claim tx still pays the chain: a base signature fee plus a small priority fee attached so the tx is more likely to land (together often about 0.000007 SOL). If that epoch’s leftover reward is smaller, the line can look red. That is fee vs dust reward, not your ARX stake being taken.",
  },
  {
    q: "I already undelegated. Why can’t I withdraw my ARX?",
    a: "Undelegate only starts cooldown. ARX stays in the stake account until Withdraw. This app turns Withdraw on only after leftover reward epochs are gone and unbonding has finished (current epoch past deactivation — often about two Arcium epochs / ~24 hours). That cooldown is an estimate, not a guarantee. Leftover claims are why this helper exists.",
  },
  {
    q: "Why claim tiny “dust” epochs if they cost more than they pay?",
    a: "The staking program tracks last claimed epoch and expects claims in order. This app lists the next epochs that way and does not skip dust. Later epochs and withdraw stay blocked here until that list is cleared. Dust can cost more in fees than it pays; you claim it to exit, not for profit.",
  },
  {
    q: "Why so many transactions? Why isn’t this one click on-chain?",
    a: "Each leftover epoch needs its own indexer Merkle proof. Those proofs are large, so Solana’s ~1232-byte tx limit usually means one claim instruction per transaction. Claim all still tries one wallet approval to sign the remaining set, then this site submits them. The wallet may ask again if a blockhash expires. We do not put every epoch in a single on-chain transaction.",
  },
  {
    q: "Is this the official Arcium site?",
    a: "No. Unofficial community helper. Not affiliated with Arcium. You sign in your own wallet. For staking and docs use the official portal. We do not speak for Arcium’s roadmap.",
  },
  {
    q: "Do I paste a private key?",
    a: "No. Lookup is read-only. Connect a Wallet Standard wallet (Phantom, Solflare, or Backpack) only to sign. This page does not custody keys or funds.",
  },
  {
    q: "Lookup vs Connect — what is the difference?",
    a: "Paste one or more delegator / withdrawal-authority addresses (newlines, commas, or spaces; connect can fill the first), then Lookup. Valid addresses still run if some tokens are invalid. Connect is for Claim, Undelegate, and Withdraw. You still have to click Lookup after connecting.",
  },
  {
    q: "I have two cards for the same operator. Is that a bug?",
    a: "Usually not. Each delegated stake account is its own position. This app claims and exits per card and does not mix two positions into one Claim all.",
  },
  {
    q: "A claim failed. Did I lose money?",
    a: "If a transaction is included and the instruction fails, you can still pay the small Solana fee; the leftover reward is not paid out. If a tx never lands, you typically do not pay that fee. Force refresh if a row still shows after a claim you believe landed.",
  },
];

function FaqList() {
  return (
    <section className="faq" aria-labelledby="faq-heading">
      <h2 id="faq-heading">FAQ</h2>
      {FAQ_ITEMS.map((item) => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}
    </section>
  );
}

function IdleGuide() {
  return (
    <footer className="sheet-foot">
      <ol className="guide-steps">
        <li>
          <span className="guide-n">Paste</span>
          <strong>Solana address</strong>
          <span>Read-only lookup. One or more delegator / withdrawal authorities. No wallet yet.</span>
        </li>
        <li>
          <span className="guide-n">Review</span>
          <strong>Positions</strong>
          <span>Epoch proofs stream in. Claim SOL on that card, then undelegate / withdraw ARX.</span>
        </li>
        <li>
          <span className="guide-n">Sign</span>
          <strong>Wallet Standard</strong>
          <span>Phantom, Solflare, or Backpack. One approval signs remaining claims; we submit them.</span>
        </li>
      </ol>
      <p className="guide-caption">
        Never paste a private key — this site does not take custody. Unofficial, not Arcium. Connect
        the withdrawal-authority wallet to sign; lookup works without it.
      </p>
      <FaqList />
    </footer>
  );
}

function LookupSheet({
  address,
  busy,
  error,
  notices,
  note,
  compact,
  footer,
  onAddress,
  onLookup,
}: {
  address: string;
  busy: boolean;
  error: string | null;
  notices: string[];
  note: string;
  compact?: boolean;
  footer?: ReactNode;
  onAddress: (value: string) => void;
  onLookup: (e: FormEvent) => void;
}) {
  const invalid = Boolean(error);
  return (
    <section className={compact ? "sheet sheet--compact" : "sheet"}>
      <div className="sheet-main">
        <AppChrome />
        <p className="disclaimer" role="note">
          Unofficial community tool. Not affiliated with Arcium. You sign every transaction in your
          wallet; failed on-chain claims can still cost a network fee.{" "}
          <a href="https://stake.arcium.com/" target="_blank" rel="noreferrer">
            Official staking portal
          </a>
        </p>
        <MaintainerLinks />
        <form className="hero" onSubmit={onLookup}>
          <div className={invalid ? "lookup-join lookup-join--invalid" : "lookup-join"}>
            <textarea
              rows={address.includes("\n") ? 3 : 1}
              placeholder="Delegator Solana address — paste several, separated by newline, comma, or space"
              value={address}
              onChange={(e) => onAddress(e.target.value)}
              spellCheck={false}
              aria-invalid={invalid ? true : undefined}
              aria-label="Delegator Solana addresses"
            />
            <button type="submit" className="primary" disabled={busy}>
              {busy ? "Fetching…" : "Lookup"}
            </button>
          </div>
          <WalletMultiButton />
        </form>
        {error ? (
          <p className="err" role="alert">
            {error}
          </p>
        ) : null}
        {notices.length > 0 ? (
          <ul className="lookup-notices" role="status">
            {notices.map((line, i) => (
              <li key={`${i}:${line}`}>{line}</li>
            ))}
          </ul>
        ) : null}
        {!error && note ? <p className="note">{note}</p> : null}
      </div>
      {footer}
    </section>
  );
}

function EmptyPositions() {
  return (
    <section className="empty-panel">
      <h2>No delegated positions</h2>
      <p>
        This master account has no delegated stake to list. Typical cases: already withdrawn, never
        delegated, or a different address than the withdrawal authority.
      </p>
      <p className="empty-hint">Force refresh after a withdraw, or look up the wallet that still holds the position.</p>
    </section>
  );
}

function LookupSkeleton() {
  return (
    <div className="skel-list" aria-hidden="true">
      <div className="skel-block">
        <div className="skel-card" />
        <div className="skel-table" />
      </div>
      <div className="skel-block">
        <div className="skel-card" />
        <div className="skel-table" />
      </div>
    </div>
  );
}

function ClaimApp() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const [address, setAddress] = useState(
    () => (typeof window !== "undefined" ? readAddressParam(window.location.search) : null) ?? "",
  );
  const [lookups, setLookups] = useState<AddressLookupState[] | null>(null);
  const [lookupInFlight, setLookupInFlight] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [claimEvents, setClaimEvents] = useState<ActivityEvent[]>([]);
  const [claiming, setClaiming] = useState(false);
  const [packSize, setPackSize] = useState(INITIAL_BATCH_SIZE);
  const [currentEpoch, setCurrentEpoch] = useState<bigint | null>(null);
  const lookupRunId = useRef(0);
  const claimedEpochKeys = useRef(new Set<string>());
  const addressRef = useRef(address);
  addressRef.current = address;
  const walletPkSeen = useRef<string | null>(null);
  const lastAutoFillPk = useRef<string | null>(null);

  useEffect(() => {
    const next = wallet.publicKey?.toBase58() ?? null;
    const prev = walletPkSeen.current;
    walletPkSeen.current = next;
    const query = typeof window !== "undefined" ? readAddressParam(window.location.search) : null;
    const fill = walletAddressAfterPkChange({
      prevPk: prev,
      nextPk: next,
      field: addressRef.current,
      queryAddress: query,
      lastAutoFillPk: lastAutoFillPk.current,
    });
    if (fill === null) return;
    lastAutoFillPk.current = fill;
    setAddress(fill);
    replaceAddressSearchParam(fill);
  }, [wallet.publicKey]);

  const onAddressChange = useCallback((value: string) => {
    setAddress(value);
    if (!value.trim()) replaceAddressSearchParam(null);
  }, []);

  const patchLookup = useCallback(
    (owner: string, runId: number, patch: (cur: AddressLookupState) => AddressLookupState) => {
      if (runId !== lookupRunId.current) return;
      setLookups((prev) => prev?.map((item) => (item.address === owner ? patch(item) : item)) ?? null);
    },
    [],
  );

  const runLookup = useCallback(
    async (skipCache: boolean, override?: string) => {
      const parsed = parseLookupAddresses(override ?? address);
      const parseNotices = lookupParseNotices(parsed);
      setNotices(parseNotices);
      setClaimEvents([]);
      setCurrentEpoch(null);
      if (parsed.valid.length === 0) {
        setLookups(null);
        setError((override ?? address).trim() ? "No valid Solana address." : "Paste a Solana address.");
        setNote("");
        return;
      }
      setError(null);
      const runId = ++lookupRunId.current;
      claimedEpochKeys.current = new Set();
      const groups: AddressLookupState[] = parsed.valid.map((pk) => ({
        address: pk,
        shells: null,
        rows: [],
        error: null,
        lookupPending: true,
      }));
      setLookups(groups);
      setNote(
        parsed.valid.length === 1
          ? "Looking up positions…"
          : `Looking up 1/${parsed.valid.length} · ${ellipsisPk(parsed.valid[0]!)}`,
      );
      setLookupInFlight(true);
      replaceAddressSearchParam(parsed.valid.join(","));
      const multi = parsed.valid.length > 1;
      const stillThisRun = () => runId === lookupRunId.current;
      try {
        for (let i = 0; i < parsed.valid.length; i++) {
          if (!stillThisRun()) return;
          const pk = parsed.valid[i]!;
          if (multi) {
            setNote(`Looking up ${i + 1}/${parsed.valid.length} · ${ellipsisPk(pk)}`);
          }
          try {
            const result = await lookupClaimable(
              connection,
              pk,
              (p: LookupProgress) => {
                if (!stillThisRun()) return;
                switch (p.kind) {
                  case "positions":
                    groups[i] = { ...groups[i]!, shells: p.positions, error: null };
                    patchLookup(pk, runId, (cur) => ({ ...cur, shells: p.positions, error: null }));
                    setCurrentEpoch(p.currentEpoch);
                    setNote(
                      multi
                        ? `${i + 1}/${parsed.valid.length} · ${ellipsisPk(pk)} · Arcium epoch ${p.currentEpoch.toString()}. Streaming proofs…`
                        : `Arcium epoch ${p.currentEpoch.toString()}. Streaming proofs…`,
                    );
                    return;
                  case "row":
                    groups[i] = {
                      ...groups[i]!,
                      rows: dropClaimedRows([...groups[i]!.rows, p.row], claimedEpochKeys.current),
                    };
                    patchLookup(pk, runId, (cur) => ({
                      ...cur,
                      rows: dropClaimedRows([...cur.rows, p.row], claimedEpochKeys.current),
                    }));
                    setCurrentEpoch(p.currentEpoch);
                    setNote(
                      multi
                        ? `${i + 1}/${parsed.valid.length} · ${ellipsisPk(pk)} · proofs ${p.fetched}/${p.total}`
                        : `Arcium epoch ${p.currentEpoch.toString()}. Fetching proofs ${p.fetched}/${p.total}`,
                    );
                    return;
                  default: {
                    const _exhaustive: never = p;
                    return _exhaustive;
                  }
                }
              },
              skipCache,
            );
            if (!stillThisRun()) return;
            const rows = dropClaimedRows(result.rows, claimedEpochKeys.current);
            groups[i] = { ...groups[i]!, rows, error: null, lookupPending: false };
            patchLookup(pk, runId, (cur) => ({
              ...cur,
              rows,
              error: null,
              lookupPending: false,
            }));
            setCurrentEpoch(result.currentEpoch);
            if (multi) setNote(lookupRunSummary(groups));
            else setNote(`Arcium epoch ${result.currentEpoch.toString()}. ${result.note}`.trim());
          } catch (err) {
            if (!stillThisRun()) return;
            const message = err instanceof Error ? err.message : String(err);
            if (!multi) {
              setLookups(null);
              setError(message);
            } else {
              groups[i] = { ...groups[i]!, error: message, lookupPending: false };
              patchLookup(pk, runId, (cur) => ({ ...cur, error: message, lookupPending: false }));
              setNote(lookupRunSummary(groups));
            }
          }
        }
        if (stillThisRun() && multi) setNote(lookupRunSummary(groups));
      } finally {
        if (stillThisRun()) setLookupInFlight(false);
      }
    },
    [address, connection, patchLookup],
  );

  const initialAddressQuery = useRef(
    typeof window !== "undefined" ? readAddressParam(window.location.search) : null,
  );
  useEffect(() => {
    const raw = initialAddressQuery.current;
    if (raw === null) return;
    setAddress(raw);
    const parsed = parseLookupAddresses(raw);
    if (parsed.valid.length === 0) {
      setNotices(lookupParseNotices(parsed));
      setError(raw.trim() ? "No valid Solana address." : "Paste a Solana address.");
      return;
    }
    if (deepLinkLookupStarted) return;
    deepLinkLookupStarted = true;
    void runLookup(false, raw);
  }, []);

  const onLookup = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      void runLookup(false);
    },
    [runLookup],
  );

  const onForceRefresh = useCallback(() => {
    clearCachedProofs();
    void runLookup(true);
  }, [runLookup]);

  const allRows = lookups?.flatMap((g) => g.rows) ?? [];
  const ready = allRows.filter((r) => r.status === "proof-ready");
  const totalLamports = ready.reduce((sum, r) => sum + r.amountLamports, 0n);
  const multiAddress = (lookups?.length ?? 0) > 1;
  const operatorPrimaryByStakeAcc = useMemo(
    () =>
      new Map(
        (lookups ?? []).flatMap((g) => g.shells ?? []).map((s) => [s.delegatedStakeAcc, s.primaryStake]),
      ),
    [lookups],
  );
  const stakeAccOrder = useMemo(
    () => (lookups ?? []).flatMap((g) => (g.shells ?? []).map((s) => s.delegatedStakeAcc)),
    [lookups],
  );

  const runClaim = useCallback(
    async (slice: ClaimableRow[]) => {
      if (!wallet.connected || !wallet.publicKey) {
        setVisible(true);
        return;
      }
      if (!wallet.signTransaction) {
        setError("Wallet cannot sign transactions");
        return;
      }
      setError(null);
      setClaiming(true);
      setClaimEvents([]);
      const groups = groupRowsByStakeAccOrder(slice, stakeAccOrder);
      try {
        for (const group of groups) {
          const result = await sendClaimBatches({
            connection,
            wallet: {
              publicKey: wallet.publicKey,
              signTransaction: wallet.signTransaction,
              signAllTransactions: wallet.signAllTransactions,
            },
            rows: group,
            packSize,
            onProgress: (event) => {
              setClaimEvents((prev) => [...prev, event]);
              switch (event.kind) {
                case "fitting":
                case "approve":
                case "sending":
                case "confirming":
                case "submitted":
                case "claim-error":
                  return;
                case "claimed": {
                  const gone = epochRowKey(event);
                  claimedEpochKeys.current.add(gone);
                  setLookups((prev) =>
                    prev?.map((g) => ({
                      ...g,
                      rows: g.rows.filter((r) => epochRowKey(r) !== gone),
                    })) ?? null,
                  );
                  return;
                }
                default: {
                  const _exhaustive: never = event;
                  return _exhaustive;
                }
              }
            },
          });
          if (result.claimedKeys.length > 0) {
            for (const key of result.claimedKeys) claimedEpochKeys.current.add(key);
            const gone = claimedEpochKeys.current;
            setLookups((prev) =>
              prev?.map((g) => ({
                ...g,
                rows: dropClaimedRows(g.rows, gone),
              })) ?? null,
            );
          }
          if (result.stoppedAt) {
            setError(`Stopped: ${result.stoppedAt}`);
            break;
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setClaiming(false);
      }
    },
    [connection, packSize, setVisible, stakeAccOrder, wallet],
  );

  const runExit = useCallback(
    async (action: ExitAction, shell: PositionShell, ownerAddress: string) => {
      if (!wallet.connected || !wallet.publicKey) {
        setVisible(true);
        return;
      }
      if (!wallet.signTransaction) {
        setError("Wallet cannot sign transactions");
        return;
      }
      if (wallet.publicKey.toBase58() !== shell.withdrawalAuthority || !shell.isWithdrawalAuthority) {
        setError("Connected wallet is not this position's withdrawal authority");
        return;
      }
      let confirmed = false;
      switch (action) {
        case "undelegate":
          confirmed = window.confirm(
            "Undelegate starts ~2-epoch unbonding (~24h). ARX stays in the stake account until you withdraw. No rewards during unbonding.",
          );
          break;
        case "withdraw":
          confirmed = window.confirm(
            "Withdraw ARX sends tokens to your ARX token account and closes this delegated position.",
          );
          break;
        default: {
          const _exhaustive: never = action;
          setError(String(_exhaustive));
          return;
        }
      }
      if (!confirmed) return;
      setError(null);
      setClaiming(true);
      setClaimEvents([]);
      try {
        const walletLike = {
          publicKey: wallet.publicKey,
          signTransaction: wallet.signTransaction,
        };
        const onProgress = (event: ExitProgress) => setClaimEvents((prev) => [...prev, event]);
        let result: { signature?: string; stoppedAt?: string };
        switch (action) {
          case "undelegate":
            result = await sendUndelegate({
              connection,
              wallet: walletLike,
              shell,
              onProgress,
            });
            break;
          case "withdraw":
            result = await sendWithdraw({
              connection,
              wallet: walletLike,
              shell,
              onProgress,
            });
            break;
          default: {
            const _exhaustive: never = action;
            setError(String(_exhaustive));
            return;
          }
        }
        if (result.stoppedAt) {
          setError(result.stoppedAt);
          return;
        }
        const owner = ownerAddress || wallet.publicKey.toBase58();
        const refreshed = await refreshPositionExit(connection, owner, shell.stakeOffset);
        setCurrentEpoch(refreshed.currentEpoch);
        if (action === "withdraw" || refreshed.closed) {
          setLookups((prev) =>
            prev?.map((g) =>
              g.address !== owner
                ? g
                : {
                    ...g,
                    shells: (g.shells ?? []).filter((s) => s.delegatedStakeAcc !== shell.delegatedStakeAcc),
                    rows: g.rows.filter((r) => r.delegatedStakeAcc !== shell.delegatedStakeAcc),
                  },
            ) ?? null,
          );
        } else {
          setLookups((prev) =>
            prev?.map((g) => ({
              ...g,
              shells:
                g.shells?.map((s) =>
                  s.delegatedStakeAcc === shell.delegatedStakeAcc
                    ? { ...s, deactivationEpoch: refreshed.deactivationEpoch }
                    : s,
                ) ?? null,
            })) ?? null,
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setClaiming(false);
      }
    },
    [connection, setVisible, wallet],
  );

  const idle = lookups === null;
  const lookupLocked = lookupInFlight || claiming;

  return (
    <div className={idle ? "wrap wrap--idle" : "wrap wrap--results"}>
      <LookupSheet
        address={address}
        busy={lookupLocked}
        error={error}
        notices={notices}
        note={note}
        compact={!idle}
        footer={idle && !lookupLocked ? <IdleGuide /> : undefined}
        onAddress={onAddressChange}
        onLookup={onLookup}
      />

      {lookups ? (
        <>
          <div className="claim-head">
            <div className="ink-card">
              <div className="ink-copy">
                <span className="stat-label">Claimable</span>
                <div className="ink-value">{lamportsToSol(totalLamports)} SOL</div>
                <span className="ink-meta">{claimableHeadlineMeta(lookups.length, ready.length)}</span>
              </div>
              <div className="toolbar-actions">
                <label className="batch-label">
                  claims per tx
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={packSize}
                    disabled={lookupLocked}
                    onChange={(e) => setPackSize(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
                {multiAddress ? null : (
                  <button type="button" className="primary" disabled={lookupLocked || ready.length === 0} onClick={() => void runClaim(ready)}>
                    Claim all
                  </button>
                )}
                <button type="button" className="ghost" disabled={lookupLocked || lookups.length === 0} onClick={onForceRefresh}>
                  Force refresh
                </button>
              </div>
            </div>
            <ActivityStrip
              events={claimEvents}
              claiming={claiming}
              lookupAddress={lookups.length === 1 ? lookups[0]!.address : address}
              operatorPrimaryByStakeAcc={operatorPrimaryByStakeAcc}
            />
          </div>

          <div className="pos-list">
            {lookups.map((group) => {
              const positions = positionsFromLookup(group);
              const pending = isLookupGroupBusy(group);
              const groupTotals = groupReadyTotals(group.rows);
              const awaitingShells = pending && positions.length === 0;
              return (
                <div className="addr-group" key={group.address}>
                  {multiAddress ? (
                    <AddressHeading
                      address={group.address}
                      claimableLamports={groupTotals.lamports}
                      epochs={groupTotals.epochs}
                    />
                  ) : null}
                  {group.error ? (
                    <p className="addr-error" role="alert">
                      {group.error}
                    </p>
                  ) : null}
                  {awaitingShells ? (
                    <LookupSkeleton />
                  ) : group.error && positions.length === 0 ? null : positions.length === 0 ? (
                    <EmptyPositions />
                  ) : (
                    positions.map((p) => (
                      <PositionBlock
                        key={`${group.address}:${p.acc}`}
                        p={p}
                        busy={claiming || pending}
                        packSize={packSize}
                        currentEpoch={currentEpoch}
                        walletPk={wallet.publicKey?.toBase58() ?? null}
                        onClaim={runClaim}
                        onUndelegate={(shell) => void runExit("undelegate", shell, group.address)}
                        onWithdraw={(shell) => void runExit("withdraw", shell, group.address)}
                      />
                    ))
                  )}
                </div>
              );
            })}
          </div>
          <FaqList />
        </>
      ) : null}
      <TipDev />
    </div>
  );
}

export default function App() {
  const wallets = useMemo(() => [], []);
  const Conn = ConnectionProvider as FC<{
    endpoint: string;
    config?: { commitment?: string };
    children?: ReactNode;
  }>;
  const Wallets = WalletProvider as FC<{
    wallets: never[];
    autoConnect?: boolean;
    children?: ReactNode;
  }>;
  const Modal = WalletModalProvider as FC<{ children?: ReactNode }>;
  return (
    <Conn endpoint={RPC} config={{ commitment: "confirmed" }}>
      <Wallets wallets={wallets} autoConnect={false}>
        <Modal>
          <ClaimApp />
        </Modal>
      </Wallets>
    </Conn>
  );
}
