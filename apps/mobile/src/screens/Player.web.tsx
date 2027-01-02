// Plays a video or a recording in its place on the page, with the captions the school added.
export function Player({
  src,
  captions,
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
  return (
    <video
      src={src}
      aria-label={name}
      controls
      autoPlay
      playsInline
      onError={failed}
      style={{ width: '100%', height: sound ? 90 : 210, borderRadius: 18 }}
    >
      {captions && <track kind="captions" label="Captions" src={captions} />}
    </video>
  )
}
