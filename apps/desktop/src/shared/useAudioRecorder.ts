import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "./useLocale";
import { beginUpdateDraftWork } from "./useUpdateDraftGuard";

// Голосовая заметка, не подкаст — 5 минут с запасом покрывает реальный
// сценарий использования и держит decoded-размер (см. notes.rs::MAX_AUDIO_BYTES)
// в разумных границах без явного ограничения пользователем.
const MAX_RECORDING_MS = 5 * 60 * 1000;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function closeStream(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

function attachHandlers(
  recorder: MediaRecorder,
  stream: MediaStream,
  chunks: Blob[],
  onRecorded: (base64: string) => void,
  onFinished: () => void,
  onFailed: () => void,
) {
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  recorder.onstop = () => {
    closeStream(stream);
    const blob = new Blob(chunks, { type: "audio/webm" });
    void blobToBase64(blob).then(onRecorded).catch(onFailed).finally(onFinished);
  };
}

async function openRecorder(
  deviceId: string | null,
  cancelled: () => boolean,
  onRecorded: (base64: string) => void,
  onFinished: () => void,
  onFailed: () => void,
): Promise<MediaRecorder | null> {
  let stream: MediaStream | null = null;
  try {
    const audio = deviceId ? { deviceId: { exact: deviceId } } : true;
    stream = await navigator.mediaDevices.getUserMedia({ audio });
    if (cancelled()) {
      closeStream(stream);
      onFinished();
      return null;
    }
    const recorder = new MediaRecorder(stream);
    attachHandlers(recorder, stream, [], onRecorded, onFinished, onFailed);
    recorder.start();
    return recorder;
  } catch {
    if (stream) closeStream(stream);
    onFinished();
    if (!cancelled()) onFailed();
    return null;
  }
}

type RecordingWork = { cancelled: boolean; finish: () => void };

// Раздел 16 ТЗ: явный старт/стоп записи, никакой фоновой или автоматической
// записи — пользователь всегда видит активную запись и сам её завершает.
export function useAudioRecorder(onRecorded: (base64: string) => void, deviceId: string | null = null) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const workRef = useRef<RecordingWork | null>(null);
  const { t } = useLocale();

  // Общий путь для ручной остановки, автостопа по таймауту и unmount-очистки
  // — везде одно и то же действие: снять таймер и остановить recorder.
  const stopRecording = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    recorderRef.current?.stop(); recorderRef.current = null;
    setRecording(false);
  }, []);

  const start = useCallback(async () => {
    if (workRef.current) return;
    const work = { cancelled: false, finish: beginUpdateDraftWork() };
    workRef.current = work;
    setError(null);
    const recorder = await openRecorder(deviceId, () => work.cancelled, onRecorded,
      () => { work.finish(); workRef.current = null; }, () => setError(t("notes.micUnavailable")));
    if (!recorder) return;
    if (work.cancelled) { recorder.stop(); return; }
    recorderRef.current = recorder;
    setRecording(true);
    timerRef.current = window.setTimeout(stopRecording, MAX_RECORDING_MS);
  }, [deviceId, onRecorded, stopRecording, t]);

  // Размонтирование во время активной записи (переключение вкладки/профиля)
  // не должно оставлять висящий MediaRecorder с открытым потоком микрофона.
  useEffect(() => () => {
    if (workRef.current) workRef.current.cancelled = true;
    stopRecording();
  }, [stopRecording]);

  return { recording, error, start, stop: stopRecording };
}
