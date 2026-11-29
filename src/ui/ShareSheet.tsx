// Share sheet: renders the PNG when it opens (doubles as preview), then shares the ready-made blob
// directly in the click handler so iOS Safari keeps the user activation.
import { useEffect, useRef, useState } from 'react';
import { useLang, useT } from '../i18n';
import { goalCardPNG, goalText, shareFilename, shareOrDownload, summaryCardPNG, summaryText } from '../share';
import { Modal, useToast } from './common';
import { useData } from './data';
import { useTheme } from './theme';

export type ShareTarget = { kind: 'summary' } | { kind: 'goal'; goalId: string };

export function ShareSheet({ target, onClose }: { target: ShareTarget; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const theme = useTheme();
  const toast = useToast();
  const data = useData();
  // Freeze the data at open so the image and text match what the user saw.
  const snapshot = useRef(data);
  const goalId = target.kind === 'goal' ? target.goalId : null;
  const goal = goalId ? data.goals.find((g) => g.id === goalId) : undefined;

  const [img, setImg] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [manualText, setManualText] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    setImg(null);
    setFailed(false);
    const d = snapshot.current;
    const base = { summary: d.summary, goals: d.goals, lang, theme };
    const p = goalId ? goalCardPNG({ ...base, subgoals: d.subgoals, goalId }) : summaryCardPNG(base);
    p.then((blob) => {
      if (!live) return;
      url = URL.createObjectURL(blob);
      setImg({ blob, url });
    }).catch((e: unknown) => {
      console.error(e);
      if (live) setFailed(true);
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [goalId, lang, theme]);

  const filename = shareFilename(new Date(), goal?.name);

  function share() {
    if (!img || busy) return;
    setBusy(true);
    // No await before this call: keeps the user gesture alive for navigator.share.
    shareOrDownload(img.blob, filename)
      .then((r) => {
        if (r === 'downloaded') toast(t('shareDownloaded'));
        else if (r === 'shared') onClose();
      })
      .catch((e: unknown) => {
        console.error(e);
        toast(t('shareFailed'), 'error');
      })
      .finally(() => setBusy(false));
  }

  function buildText(): string {
    const d = snapshot.current;
    return goalId
      ? goalText({ summary: d.summary, goals: d.goals, subgoals: d.subgoals, goalId, lang })
      : summaryText({ summary: d.summary, goals: d.goals, lang });
  }

  async function copy() {
    let text: string;
    try {
      text = buildText();
    } catch (e) {
      console.error(e);
      toast(t('shareTextFailed'), 'error');
      return;
    }
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      toast(t('copied'));
    } catch (e) {
      console.warn(e);
      // Clipboard blocked (e.g. insecure context) — show the text so it can be copied by hand.
      setManualText(text);
      toast(t('copyFailed'), 'error');
    }
  }

  return (
    <Modal
      title={goal ? t('shareGoalTitle', { name: `${goal.emoji} ${goal.name}` }) : t('shareSummaryTitle')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={() => void copy()}>
            {t('copyText')}
          </button>
          <button type="button" className="btn btn-primary" onClick={share} disabled={!img || busy}>
            {t('shareWhatsApp')}
          </button>
        </>
      }
    >
      <div className="share-preview">
        {img ? (
          <img src={img.url} alt={t('sharePreviewAlt')} />
        ) : failed ? (
          <p className="share-preview-msg">{t('shareImageFailed')}</p>
        ) : (
          <p className="share-preview-msg">
            <span className="spinner" aria-hidden="true" /> {t('sharePreparing')}
          </p>
        )}
      </div>
      <p className="muted small">{t('shareHint')}</p>
      {manualText !== null && (
        <textarea
          className="input textarea manual-copy"
          readOnly
          value={manualText}
          rows={8}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={t('copyText')}
        />
      )}
    </Modal>
  );
}
