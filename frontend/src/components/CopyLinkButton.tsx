import { useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import { copyText } from '../services/cameras';

interface CopyLinkButtonProps {
  url: string | null;
  label: string;
}

export function CopyLinkButton({ url, label }: CopyLinkButtonProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!url) return;
    if (await copyText(url)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <button
      type="button"
      className="icon-button icon-button-download"
      onClick={() => void copy()}
      disabled={!url}
      aria-label={label}
      title={copied ? 'Copiado' : label}
    >
      {copied ? <Check size={18} /> : <Link2 size={18} />}
    </button>
  );
}
