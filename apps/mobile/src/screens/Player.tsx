import { useEffect } from 'react'
import { useEvent } from 'expo'
import { VideoView, useVideoPlayer } from 'expo-video'

// Plays a video or a recording in its place on the page. The player of a phone shows only captions that
// are inside the video. Player.web.tsx also shows those the school added.
export function Player({
  src,
  name,
  sound,
  failed,
}: {
  src: string
  captions?: string
  name: string
  sound: boolean
  failed: () => void
}) {
  const player = useVideoPlayer(src, (x) => x.play())
  const { status } = useEvent(player, 'statusChange', { status: player.status })
  useEffect(() => {
    if (status === 'error') failed()
  }, [status])
  return (
    <VideoView
      player={player}
      aria-label={name}
      nativeControls
      style={{ width: '100%', height: sound ? 90 : 210, borderRadius: 18 }}
    />
  )
}
