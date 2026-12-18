import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useState } from "react";
import {
  TIP_PRESETS,
  TIP_RECIPIENT_ADDRESS,
  parseSolToLamports,
  sendTip,
  tipFailLabel,
} from "./lib/tip";

type TipStep = "closed" | "pick" | "confirm" | "sending" | "success" | "cancelled";

export function TipDev() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const connected = Boolean(wallet.connected && wallet.publicKey && wallet.signTransaction);
  const [step, setStep] = useState<TipStep>("closed");
  const [custom, setCustom] = useState("");
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);

  const parsed = parseSolToLamports(chosen);

  const resetPick = useCallback(() => {
    setStep("pick");
    setChosen("");
    setCustom("");
    setError(null);
    setSignature(null);
  }, []);

  const onConfirm = useCallback(async () => {
    if (!wallet.publicKey || !wallet.signTransaction) return;
    const amount = parseSolToLamports(chosen);
    if (!amount.ok) {
      setError(tipFailLabel(amount.reason));
      return;
    }
    setStep("sending");
    setError(null);
    try {
      const result = await sendTip({
        connection,
        from: wallet.publicKey,
        signTransaction: wallet.signTransaction,
        lamports: amount.lamports,
      });
      if (result.ok) {
        setSignature(result.signature);
        setStep("success");
        return;
      }
      if (result.kind === "cancelled") {
        setStep("cancelled");
        setError(null);
        return;
      }
      setStep("confirm");
      setError(result.message);
    } catch (err) {
      setStep("confirm");
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [chosen, connection, wallet.publicKey, wallet.signTransaction]);

  return (
    <aside className="tip-dev" aria-label="Optional tip">
      {step === "closed" ? (
        <button
          type="button"
          className="ghost tip-open"
          title="Optional. Separate from claims."
          onClick={resetPick}
        >
          Tip the dev
        </button>
      ) : null}

      {step === "pick" ? (
        <div className="tip-panel">
          <p className="tip-label">
            Tip the dev <span className="tip-optional">(optional)</span>
          </p>
          <p className="tip-muted">Separate from claims. Choose an amount — nothing is selected.</p>
          <div className="tip-presets">
            {TIP_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                className={chosen === p ? "ghost tip-preset is-on" : "ghost tip-preset"}
                onClick={() => {
                  setChosen(p);
                  setCustom("");
                  setError(null);
                }}
              >
                {p} SOL
              </button>
            ))}
          </div>
          <label className="tip-custom">
            Custom SOL
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 0.02"
              value={custom}
              onChange={(e) => {
                setCustom(e.target.value);
                setChosen(e.target.value);
                setError(null);
              }}
              spellCheck={false}
            />
          </label>
          {chosen && !parsed.ok ? <p className="err">{tipFailLabel(parsed.reason)}</p> : null}
          <div className="tip-actions">
            <button type="button" className="ghost" onClick={() => setStep("closed")}>
              Close
            </button>
            <button
              type="button"
              className="primary"
              disabled={!parsed.ok}
              onClick={() => {
                if (!parsed.ok) return;
                setError(null);
                setStep("confirm");
              }}
            >
              Review
            </button>
          </div>
        </div>
      ) : null}

      {step === "confirm" || step === "sending" ? (
        <div className="tip-panel" role="dialog" aria-labelledby="tip-confirm-title">
          <p id="tip-confirm-title" className="tip-label">
            Confirm optional tip
          </p>
          <p className="tip-muted">
            This is not a fee and is not bundled with any claim.
            {connected ? "" : " Connect a wallet to send."}
          </p>
          <dl className="tip-review">
            <div>
              <dt>Amount</dt>
              <dd>{chosen} SOL</dd>
            </div>
            <div>
              <dt>Recipient</dt>
              <dd className="tip-pk">{TIP_RECIPIENT_ADDRESS}</dd>
            </div>
          </dl>
          {error ? (
            <p className="err" role="alert">
              {error}
            </p>
          ) : null}
          <div className="tip-actions">
            <button type="button" className="ghost" disabled={step === "sending"} onClick={resetPick}>
              Back
            </button>
            <button
              type="button"
              className="primary"
              disabled={step === "sending" || !connected}
              title={connected ? "Sends a separate SOL transfer" : "Connect a wallet to send"}
              onClick={() => void onConfirm()}
            >
              {step === "sending" ? "Sending…" : "Send tip"}
            </button>
          </div>
        </div>
      ) : null}

      {step === "cancelled" ? (
        <div className="tip-panel">
          <p className="tip-muted">Signature cancelled. No tip was sent.</p>
          <div className="tip-actions">
            <button type="button" className="ghost" onClick={() => setStep("closed")}>
              Close
            </button>
            <button type="button" className="ghost" onClick={resetPick}>
              Try again
            </button>
          </div>
        </div>
      ) : null}

      {step === "success" && signature ? (
        <div className="tip-panel">
          <p className="tip-ok">Thanks. Tip sent.</p>
          <a href={`https://solscan.io/tx/${signature}`} target="_blank" rel="noreferrer">
            View on Solscan
          </a>
          <div className="tip-actions">
            <button type="button" className="ghost" onClick={() => setStep("closed")}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </aside>
  );
}
