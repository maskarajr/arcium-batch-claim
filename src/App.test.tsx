import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PublicKey } from "@solana/web3.js";
import { useSyncExternalStore, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaimableRow, LookupProgress, PositionShell } from "./lib/types";

const { sendClaimBatchesMock } = vi.hoisted(() => ({
  sendClaimBatchesMock: vi.fn(),
}));

type LookupJob = {
  owner: string;
  onProgress?: (p: LookupProgress) => void;
  resolve: (value: { rows: ClaimableRow[]; currentEpoch: bigint; note: string }) => void;
  reject: (err: unknown) => void;
};

const lookupJobs: LookupJob[] = [];

vi.mock("./lib/positions", () => ({
  lookupClaimable: vi.fn(
    (
      _connection: unknown,
      owner: string,
      onProgress?: (p: LookupProgress) => void,
    ) =>
      new Promise<{ rows: ClaimableRow[]; currentEpoch: bigint; note: string }>((resolve, reject) => {
        lookupJobs.push({ owner, onProgress, resolve, reject });
      }),
  ),
  refreshPositionExit: vi.fn(),
}));

vi.mock("./lib/claim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/claim")>();
  return { ...actual, sendClaimBatches: sendClaimBatchesMock };
});

type WalletSnap = {
  connected: boolean;
  publicKey: PublicKey | null;
  signTransaction: (tx: unknown) => Promise<unknown>;
  signAllTransactions: (txs: unknown[]) => Promise<unknown[]>;
};

let walletSnap: WalletSnap = {
  connected: false,
  publicKey: null,
  signTransaction: async (tx) => tx,
  signAllTransactions: async (txs) => txs,
};
const walletListeners = new Set<() => void>();

function publishWallet(patch: Partial<WalletSnap>) {
  walletSnap = { ...walletSnap, ...patch };
  walletListeners.forEach((l) => l());
}

vi.mock("@solana/wallet-adapter-react", () => ({
  ConnectionProvider: ({ children }: { children?: ReactNode }) => children,
  WalletProvider: ({ children }: { children?: ReactNode }) => children,
  useConnection: () => ({ connection: {} }),
  useWallet: () =>
    useSyncExternalStore(
      (cb) => {
        walletListeners.add(cb);
        return () => walletListeners.delete(cb);
      },
      () => walletSnap,
    ),
}));

vi.mock("@solana/wallet-adapter-react-ui", () => ({
  WalletModalProvider: ({ children }: { children?: ReactNode }) => children,
  WalletMultiButton: () => <button type="button">Select Wallet</button>,
  useWalletModal: () => ({ setVisible: vi.fn() }),
}));

vi.mock("@solana/wallet-adapter-react-ui/styles.css", () => ({}));

import App from "./App";

function pkByte(n: number): PublicKey {
  const bytes = new Uint8Array(32);
  bytes[31] = n;
  return new PublicKey(bytes);
}

const OWNER_A = pkByte(10);
const OWNER_B = pkByte(11);
const WALLET = pkByte(20);
const STAKE = pkByte(30).toBase58();

function shell(over: Partial<PositionShell> = {}): PositionShell {
  return {
    delegatedStakeAcc: STAKE,
    stakeOffset: 1n,
    operatorName: "Op",
    operatorOwner: pkByte(31).toBase58(),
    feeBasisPoints: 0,
    primaryAccountOwner: pkByte(32).toBase58(),
    stakeBaseUnits: 1_000_000_000n,
    primaryStake: pkByte(32).toBase58(),
    deactivationEpoch: null,
    delegationAuthority: WALLET.toBase58(),
    withdrawalAuthority: WALLET.toBase58(),
    isWithdrawalAuthority: true,
    ...over,
  };
}

function claimRow(over: Partial<ClaimableRow> = {}): ClaimableRow {
  return {
    epoch: 10n,
    stakeOffset: 1n,
    operatorName: "Op",
    operatorOwner: pkByte(31).toBase58(),
    amountLamports: 1_000n,
    status: "proof-ready",
    feeBasisPoints: 0,
    primaryAccountOwner: pkByte(32).toBase58(),
    delegatedStakeAcc: STAKE,
    stakeBaseUnits: 1_000_000_000n,
    ...over,
  };
}

async function emit(job: LookupJob, p: LookupProgress) {
  await act(async () => {
    job.onProgress?.(p);
  });
}

afterEach(() => {
  cleanup();
  lookupJobs.length = 0;
  sendClaimBatchesMock.mockReset();
  walletSnap = {
    connected: false,
    publicKey: null,
    signTransaction: async (tx) => tx,
    signAllTransactions: async (txs) => txs,
  };
  window.history.replaceState(null, "", "/");
});

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("App lookup / claim races", () => {
  it("keeps Claim and exit disabled while proofs stream, then enables Claim", async () => {
    const user = userEvent.setup();
    publishWallet({ connected: true, publicKey: WALLET });
    render(<App />);
    await user.clear(screen.getByRole("textbox", { name: /delegator solana addresses/i }));
    await user.type(
      screen.getByRole("textbox", { name: /delegator solana addresses/i }),
      OWNER_A.toBase58(),
    );
    await user.click(screen.getByRole("button", { name: "Lookup" }));
    await waitFor(() => expect(lookupJobs).toHaveLength(1));

    await emit(lookupJobs[0]!, {
      kind: "positions",
      positions: [shell()],
      currentEpoch: 40n,
    });

    expect(screen.getByText("Waiting for first proof…")).toBeInTheDocument();
    for (const btn of screen.getAllByRole("button", { name: "Claim all" })) {
      expect(btn).toBeDisabled();
    }
    expect(screen.getByRole("button", { name: /Claim next/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Undelegate" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Withdraw ARX" })).toBeDisabled();

    const row = claimRow();
    await emit(lookupJobs[0]!, {
      kind: "row",
      row,
      fetched: 1,
      total: 1,
      currentEpoch: 40n,
    });
    for (const btn of screen.getAllByRole("button", { name: "Claim all" })) {
      expect(btn).toBeDisabled();
    }

    await act(async () => {
      lookupJobs[0]!.resolve({ rows: [row], currentEpoch: 40n, note: "" });
    });

    await waitFor(() => {
      for (const btn of screen.getAllByRole("button", { name: "Claim all" })) {
        expect(btn).toBeEnabled();
      }
    });
    expect(screen.queryByText("Waiting for first proof…")).toBeNull();
  });

  it("replaces an auto-filled address when switching wallets without clearing", async () => {
    render(<App />);
    const field = () => screen.getByRole("textbox", { name: /delegator solana addresses/i });

    await act(async () => {
      publishWallet({ connected: true, publicKey: WALLET });
    });
    await waitFor(() => expect(field()).toHaveValue(WALLET.toBase58()));

    const walletB = pkByte(21);
    await act(async () => {
      publishWallet({ connected: true, publicKey: walletB });
    });
    await waitFor(() => expect(field()).toHaveValue(walletB.toBase58()));
  });

  it("does not refill a cleared field; wallet switch replaces auto-fill only", async () => {
    const user = userEvent.setup();
    render(<App />);
    const field = () => screen.getByRole("textbox", { name: /delegator solana addresses/i });

    await act(async () => {
      publishWallet({ connected: true, publicKey: WALLET });
    });
    await waitFor(() => expect(field()).toHaveValue(WALLET.toBase58()));

    await user.clear(field());
    expect(field()).toHaveValue("");

    const walletB = pkByte(21);
    await act(async () => {
      publishWallet({ connected: true, publicKey: walletB });
    });
    await waitFor(() => expect(field()).toHaveValue(walletB.toBase58()));

    await user.clear(field());
    await user.type(field(), OWNER_A.toBase58());
    await act(async () => {
      publishWallet({ connected: true, publicKey: pkByte(22) });
    });
    expect(field()).toHaveValue(OWNER_A.toBase58());
  });

  it("keeps Lookup disabled during a claim in a multi-address run, and drops stale patches", async () => {
    const user = userEvent.setup();
    publishWallet({ connected: true, publicKey: WALLET });
    render(<App />);
    const box = screen.getByRole("textbox", { name: /delegator solana addresses/i });
    await user.clear(box);
    await user.type(box, `${OWNER_A.toBase58()} ${OWNER_B.toBase58()}`);
    await user.click(screen.getByRole("button", { name: "Lookup" }));
    await waitFor(() => expect(lookupJobs).toHaveLength(1));

    const firstRow = claimRow({ epoch: 10n });
    await emit(lookupJobs[0]!, {
      kind: "positions",
      positions: [shell()],
      currentEpoch: 40n,
    });
    await emit(lookupJobs[0]!, {
      kind: "row",
      row: firstRow,
      fetched: 1,
      total: 1,
      currentEpoch: 40n,
    });
    await act(async () => {
      lookupJobs[0]!.resolve({ rows: [firstRow], currentEpoch: 40n, note: "" });
    });
    await waitFor(() => expect(lookupJobs).toHaveLength(2));

    sendClaimBatchesMock.mockImplementation(async ({ rows, onProgress }: { rows: ClaimableRow[]; onProgress: (e: unknown) => void }) => {
      const row = rows[0]!;
      onProgress({
        kind: "claimed",
        epoch: row.epoch,
        stakeOffset: row.stakeOffset,
        amountLamports: row.amountLamports,
        signature: "sig",
        operatorName: row.operatorName,
        delegatedStakeAcc: row.delegatedStakeAcc,
      });
      return { signatures: ["sig"], claimedKeys: [`${row.stakeOffset}:${row.epoch}`] };
    });

    const lookupBtn = () => screen.getByRole("button", { name: /Lookup|Fetching/ });
    expect(lookupBtn()).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Claim all" }));

    await waitFor(() => expect(sendClaimBatchesMock).toHaveBeenCalled());
    expect(lookupBtn()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Force refresh" })).toBeDisabled();

    await act(async () => {
      lookupJobs[1]!.resolve({ rows: [], currentEpoch: 40n, note: "No delegated positions" });
    });
    await waitFor(() => expect(lookupBtn()).toBeEnabled());

    await user.click(screen.getByRole("button", { name: "Force refresh" }));
    await waitFor(() => expect(lookupJobs).toHaveLength(3));

    const staleRow = claimRow({ epoch: 99n });
    await emit(lookupJobs[0]!, {
      kind: "row",
      row: staleRow,
      fetched: 2,
      total: 2,
      currentEpoch: 40n,
    });
    expect(screen.queryByText("99")).not.toBeInTheDocument();
  });

  it("does not resurrect a claimed epoch when the final rows merge", async () => {
    const user = userEvent.setup();
    publishWallet({ connected: true, publicKey: WALLET });
    render(<App />);
    const box = screen.getByRole("textbox", { name: /delegator solana addresses/i });
    await user.clear(box);
    await user.type(box, OWNER_A.toBase58());
    await user.click(screen.getByRole("button", { name: "Lookup" }));
    await waitFor(() => expect(lookupJobs).toHaveLength(1));

    const early = claimRow({ epoch: 10n });
    const later = claimRow({ epoch: 11n });
    await emit(lookupJobs[0]!, {
      kind: "positions",
      positions: [shell()],
      currentEpoch: 40n,
    });
    await emit(lookupJobs[0]!, {
      kind: "row",
      row: early,
      fetched: 1,
      total: 2,
      currentEpoch: 40n,
    });

    sendClaimBatchesMock.mockImplementation(async ({ rows, onProgress }: { rows: ClaimableRow[]; onProgress: (e: unknown) => void }) => {
      const row = rows[0]!;
      onProgress({
        kind: "claimed",
        epoch: row.epoch,
        stakeOffset: row.stakeOffset,
        amountLamports: row.amountLamports,
        signature: "sig",
        operatorName: row.operatorName,
        delegatedStakeAcc: row.delegatedStakeAcc,
      });
      return { signatures: ["sig"], claimedKeys: [`${row.stakeOffset}:${row.epoch}`] };
    });

    await act(async () => {
      lookupJobs[0]!.resolve({ rows: [early, later], currentEpoch: 40n, note: "" });
    });
    await waitFor(() => {
      for (const btn of screen.getAllByRole("button", { name: "Claim all" })) {
        expect(btn).toBeEnabled();
      }
    });
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.getByText("11")).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Claim all" })[1] ?? screen.getAllByRole("button", { name: "Claim all" })[0]!);
    await waitFor(() => expect(sendClaimBatchesMock).toHaveBeenCalled());
    expect(screen.queryByText("10")).not.toBeInTheDocument();
    expect(screen.getByText("11")).toBeInTheDocument();

    await emit(lookupJobs[0]!, {
      kind: "row",
      row: early,
      fetched: 2,
      total: 2,
      currentEpoch: 40n,
    });
    expect(screen.queryByText("10")).not.toBeInTheDocument();
  });
});
