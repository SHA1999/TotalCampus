import { Image, type ImageProps } from 'expo-image'

// A picture that only decorates. In a browser expo-image drops an empty alt, so it is hidden instead.
export const Drawing = (props: ImageProps) => <Image {...props} alt="" aria-hidden />
