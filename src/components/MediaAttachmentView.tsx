import React, { useEffect, useState } from 'react';
import {
  Video,
  Paperclip,
  ExternalLink,
  Download,
  Loader2,
  RefreshCw,
  AlertCircle,
  Image as ImageIcon,
  Music,
} from 'lucide-react';
import {
  getCachedMediaUrl,
  getMediaIdFromAttachment,
  loadMediaFromFirestore,
} from '../lib/whatsappMedia';
import type { AttachmentItem } from '../pages/WhatsAppMessages';

interface MediaAttachmentViewProps {
  att: AttachmentItem;
}

export const MediaAttachmentView: React.FC<MediaAttachmentViewProps> = ({ att }) => {
  const mediaId = getMediaIdFromAttachment(att);
  const isCloudMedia = Boolean(mediaId);
  const isExternalLink =
    !isCloudMedia &&
    Boolean(att.url) &&
    /drive\.google\.com|youtube\.com|youtu\.be|wetransfer\.com|dropbox\.com|onedrive\.live\.com/i.test(
      att.url
    );

  const isImage =
    att.type === 'image' ||
    (Boolean(att.name) && /\.(jpg|jpeg|png|webp|gif|svg|bmp|heic|heif|avif)$/i.test(att.name));
  const isVideo =
    att.type === 'video' ||
    (Boolean(att.name) && /\.(mp4|webm|mov|m4v|avi|mkv|3gp|wmv|flv|ts|ogv)$/i.test(att.name));
  const isAudio =
    att.type === 'audio' ||
    (Boolean(att.name) && /\.(mp3|ogg|wav|m4a|aac|wma|opus)$/i.test(att.name));

  const cachedUrl = getCachedMediaUrl(mediaId);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(
    isCloudMedia ? cachedUrl : att.dataUrl || att.url || null
  );
  const [loading, setLoading] = useState<boolean>(isCloudMedia && !cachedUrl);
  const [loadPct, setLoadPct] = useState<number>(cachedUrl ? 100 : 0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [legacyBroken, setLegacyBroken] = useState<boolean>(false);
  const [zoomed, setZoomed] = useState<boolean>(false);

  const fetchCloudMedia = async () => {
    if (!mediaId) return;
    setLoading(true);
    setErrorMsg(null);
    setLoadPct(5);
    try {
      const loaded = await loadMediaFromFirestore(mediaId, (pct) => setLoadPct(pct));
      setResolvedUrl(loaded.blobUrl);
    } catch (err: any) {
      console.error('Erro ao carregar mídia:', err);
      setErrorMsg(err?.message || 'Não foi possível carregar o arquivo.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLegacyBroken(false);
    if (!isCloudMedia) {
      setResolvedUrl(att.dataUrl || att.url || null);
      setLoading(false);
      setErrorMsg(null);
      return;
    }

    const hit = getCachedMediaUrl(mediaId);
    if (hit) {
      setResolvedUrl(hit);
      setLoading(false);
      setLoadPct(100);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setLoadPct(5);

    loadMediaFromFirestore(mediaId!, (pct) => {
      if (!cancelled) setLoadPct(pct);
    })
      .then((loaded) => {
        if (!cancelled) {
          setResolvedUrl(loaded.blobUrl);
          setLoading(false);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Não foi possível carregar o arquivo.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [mediaId, att.url, att.dataUrl, isCloudMedia]);

  const handleDownload = async () => {
    let targetUrl = resolvedUrl;
    if (!targetUrl && isCloudMedia && mediaId) {
      try {
        setLoading(true);
        const loaded = await loadMediaFromFirestore(mediaId, (pct) => setLoadPct(pct));
        targetUrl = loaded.blobUrl;
        setResolvedUrl(loaded.blobUrl);
      } catch (err: any) {
        setErrorMsg(err?.message || 'Erro ao baixar arquivo.');
        return;
      } finally {
        setLoading(false);
      }
    }
    if (!targetUrl) return;

    const a = document.createElement('a');
    a.href = targetUrl;
    a.download = att.name || 'arquivo';
    a.target = '_blank';
    a.rel = 'noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const displayImageSrc = resolvedUrl || att.dataUrl || (!isCloudMedia ? att.url : null);

  return (
    <div className="p-3 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 transition-all flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 min-w-0">
          {isVideo ? (
            <Video size={14} className="text-purple-600 shrink-0" />
          ) : isImage ? (
            <ImageIcon size={14} className="text-emerald-600 shrink-0" />
          ) : isAudio ? (
            <Music size={14} className="text-blue-600 shrink-0" />
          ) : (
            <Paperclip size={13} className="text-slate-500 shrink-0" />
          )}
          <span className="truncate">{att.name}</span>
          {att.size ? (
            <span className="text-[10px] text-slate-400 font-normal shrink-0">
              ({(att.size / 1024 / 1024).toFixed(2)} MB)
            </span>
          ) : null}
        </span>

        {isExternalLink ? (
          <a
            href={att.url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-[11px] text-emerald-700 hover:text-emerald-800 font-bold hover:underline shrink-0"
          >
            <span>Abrir Link</span>
            <ExternalLink size={12} />
          </a>
        ) : (
          <button
            type="button"
            onClick={handleDownload}
            disabled={loading && !resolvedUrl}
            className="flex items-center gap-1 text-[11px] text-emerald-700 hover:text-emerald-800 font-bold hover:underline shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download size={12} />
            <span>Baixar</span>
          </button>
        )}
      </div>

      {/* Loading state for cloud media (videos / large files) */}
      {isCloudMedia && loading && !resolvedUrl && (
        <div className="mt-1 p-3 bg-white border border-slate-200 rounded-lg space-y-2">
          {isImage && att.dataUrl && (
            <div className="rounded overflow-hidden max-h-48 flex items-center justify-center bg-slate-100">
              <img
                src={att.dataUrl}
                alt={att.name}
                className="max-h-48 w-auto object-contain opacity-70 blur-[1px]"
              />
            </div>
          )}
          <div className="flex items-center justify-between text-[11px] text-slate-600">
            <span className="flex items-center gap-1.5 font-semibold">
              <Loader2 size={13} className="animate-spin text-emerald-600" />
              Carregando {isVideo ? 'vídeo' : isImage ? 'foto' : 'arquivo'}...
            </span>
            <span className="font-mono text-[10px] text-slate-500">{loadPct}%</span>
          </div>
          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all duration-200"
              style={{ width: `${Math.max(8, loadPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Error state with retry */}
      {isCloudMedia && errorMsg && !loading && (
        <div className="mt-1 p-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-2 text-[11px] text-red-700">
          <span className="flex items-center gap-1.5 font-medium">
            <AlertCircle size={14} className="shrink-0" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={fetchCloudMedia}
            className="px-2.5 py-1 bg-white border border-red-200 hover:bg-red-100 rounded-md font-bold text-red-700 flex items-center gap-1 cursor-pointer shrink-0"
          >
            <RefreshCw size={11} />
            Tentar novamente
          </button>
        </div>
      )}

      {/* Image display */}
      {isImage && displayImageSrc && (!isCloudMedia || !loading || Boolean(resolvedUrl)) && !legacyBroken && (
        <>
          <div className="mt-1 rounded-lg overflow-hidden border border-slate-200 max-h-72 bg-slate-900/5 flex items-center justify-center">
            <img
              src={displayImageSrc}
              alt={att.name}
              className="max-h-72 w-auto object-contain rounded cursor-zoom-in"
              loading="lazy"
              onClick={() => setZoomed(true)}
              onError={() => {
                if (!isCloudMedia) setLegacyBroken(true);
              }}
            />
          </div>
          {zoomed && (
            <div
              className="fixed inset-0 z-[100] bg-black/85 flex items-center justify-center p-4 cursor-zoom-out"
              onClick={() => setZoomed(false)}
            >
              <img
                src={resolvedUrl || displayImageSrc}
                alt={att.name}
                className="max-h-[90vh] max-w-[92vw] object-contain rounded-lg shadow-2xl"
              />
            </div>
          )}
        </>
      )}

      {/* Video display */}
      {isVideo && isExternalLink && (
        <div className="mt-1 p-3 bg-purple-50 border border-purple-200 rounded-xl flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Video size={18} className="text-purple-600 shrink-0" />
            <div className="min-w-0">
              <span className="block font-bold text-xs text-purple-950">Vídeo em Nuvem Externa</span>
              <span className="text-[10px] text-purple-700 truncate max-w-xs block">{att.url}</span>
            </div>
          </div>
          <a
            href={att.url}
            target="_blank"
            rel="noreferrer"
            className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-xs shrink-0"
          >
            <span>Abrir Link</span>
            <ExternalLink size={12} />
          </a>
        </div>
      )}

      {isVideo && !isExternalLink && resolvedUrl && !legacyBroken && (
        <div className="mt-1 rounded-xl overflow-hidden border border-slate-300 bg-black shadow-xs">
          <video
            src={resolvedUrl}
            controls
            playsInline
            preload="metadata"
            className="max-h-72 w-full rounded-xl bg-black"
            onError={() => {
              if (!isCloudMedia) setLegacyBroken(true);
            }}
          />
        </div>
      )}

      {/* Audio display */}
      {isAudio && resolvedUrl && !legacyBroken && (
        <audio src={resolvedUrl} controls className="w-full mt-1" />
      )}

      {/* Notice if an old pre-migration server file expired */}
      {legacyBroken && (
        <div className="mt-1 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-800 font-medium flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0 text-amber-600" />
          <span>Este arquivo antigo expirou no servidor temporário. Reenvie o arquivo usando o botão Editar para salvá-lo permanentemente na nuvem.</span>
        </div>
      )}
    </div>
  );
};
