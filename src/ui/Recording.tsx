import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { offsetFrom, videoTimeAt, type Offset } from '../core/sync'
import type { Match } from '../core/types'

const VIDEO_NAME = /\.(mp4|m4v|mov|webm|mkv|avi)$/i
export const isVideo = (f: File) => f.type.startsWith('video/') || VIDEO_NAME.test(f.name)

const FRAME = 1 / 60
const STEPS: [label: string, seconds: number][] = [['−1 s', -1], ['−0.1 s', -0.1], ['−1 frame', -FRAME], ['+1 frame', FRAME], ['+0.1 s', 0.1], ['+1 s', 1]]

export interface Recording {
  video: RefObject<HTMLVideoElement | null>
  url: string | null
  /** Null until the recording has been lined up with the match. */
  offset: Offset | null
  failed: boolean
  /** Second of the recording for a tick. Null when it isn't lined up or doesn't cover that moment. */
  timeAt: (tick: number) => number | null
  /** Shows a moment while paused. */
  show: (time: number) => void
  lineUp: (offset: Offset | null) => void
  loaded: () => void
  fail: () => void
}

/** The player's own video of the match. The file stays on their computer, and only its offset is remembered. */
export function useRecording(match: Match, file: File | null): Recording {
  const video = useRef<HTMLVideoElement>(null)
  const wanted = useRef<number | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [offset, setOffset] = useState<Offset | null>(null)
  const [duration, setDuration] = useState(0)
  const [failed, setFailed] = useState(false)
  const key = file && `strafelab.video:${match.map}:${match.firstTick}:${match.length}:${file.name}:${file.size}`

  useEffect(() => {
    setFailed(false)
    setDuration(0)
    if (!file || !key) return setUrl(null)
    const saved = localStorage.getItem(key)
    setOffset(saved === null ? null : Number(saved))
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file, key])

  const show = useCallback((time: number) => {
    const v = video.current
    if (!v) return
    // Seeking takes a moment, so while dragging only the newest wish is kept.
    if (v.seeking) {
      wanted.current = time
      v.onseeked = () => {
        v.onseeked = null
        const next = wanted.current
        wanted.current = null
        if (next !== null && v.paused) show(next)
      }
    } else if (Math.abs(v.currentTime - time) > 0.001) v.currentTime = time
  }, [])

  return {
    video, url, offset, failed, show,
    timeAt: (tick) => (offset === null || failed ? null : videoTimeAt(offset, tick, match.tickRate, duration)),
    lineUp: (o) => {
      setOffset(o)
      if (!key) return
      if (o === null) localStorage.removeItem(key)
      else localStorage.setItem(key, String(o))
    },
    loaded: () => setDuration(video.current?.duration ?? 0),
    fail: () => setFailed(true),
  }
}

interface Props {
  recording: Recording
  tick: number
  tickRate: number
  onPick: (f: File | null) => void
  /** Stops the match, so the recording can be moved against a still moment. */
  onHold: () => void
}

export function RecordingPanel({ recording, tick, tickRate, onPick, onHold }: Props) {
  const { video, url, offset, failed } = recording
  const covered = recording.timeAt(tick) !== null
  const move = (seconds: number) => {
    onHold()
    const v = video.current!
    v.pause()
    if (offset === null) v.currentTime = Math.max(0, v.currentTime + seconds)
    else recording.lineUp(offset + seconds)
  }
  return (
    <figure className="recording">
      <figcaption>
        <h2>Your recording</h2>
        {!failed && offset !== null && (
          <button onClick={() => { onHold(); recording.lineUp(null) }}>Line up again</button>
        )}
        <button onClick={() => onPick(null)}>Remove</button>
      </figcaption>
      <div className="screen">
        {url && <video key={url} ref={video} src={url} controls={offset === null} playsInline preload="auto" onLoadedMetadata={recording.loaded} onError={recording.fail} />}
        {!failed && offset !== null && !covered && <p className="uncovered">The recording doesn't cover this moment.</p>}
      </div>
      {failed ? (
        <p className="hint">This browser can't play that file. MP4 with H.264 works everywhere. OBS can turn an MKV into an MP4 under File, Remux Recordings.</p>
      ) : (
        <>
          {offset === null && (
            <p className="hint">
              Line it up once: pick a kill or shot in the match, find the same instant in the video, then press the button. From then on they move together.
            </p>
          )}
          <div className="nudge">
            <div className="rates" role="group" aria-label="Move the video against the match">
              {STEPS.map(([label, s]) => (
                <button key={label} onClick={() => move(s)}>{label}</button>
              ))}
            </div>
            {offset === null ? (
              <button className="play" onClick={() => { onHold(); video.current!.pause(); recording.lineUp(offsetFrom(tick, video.current!.currentTime, tickRate)) }}>
                This is the same moment
              </button>
            ) : (
              <span className="hint">Moves only the video, if it is slightly early or late.</span>
            )}
          </div>
        </>
      )}
    </figure>
  )
}

export function AddRecording({ onPick }: { onPick: (f: File) => void }) {
  return (
    <label className="add">
      <input type="file" accept="video/*,.mkv" onChange={(e) => e.target.files?.[0] && onPick(e.target.files[0])} />
      <strong>Add your video of this match</strong>
      <span>It plays in step with the map and graph, and stays on your computer.</span>
    </label>
  )
}
