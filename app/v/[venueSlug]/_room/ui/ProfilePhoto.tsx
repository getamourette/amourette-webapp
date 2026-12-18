import { ProfilePhoto as AuthorizedPhoto } from "@/components/ProfilePhoto";

// A profile photo that can never be a broken full-screen image: on load error
// it falls back to the person's initial on bordeaux. Lazy by default — the
// whole feed is in the DOM and off-screen full-res photos must not all load
// at once on bar wifi.
export function ProfilePhoto({ src, name, className, profileId }: {
  src: string | null; name: string; className: string; initialClassName?: string; profileId?: string;
}) {
  return <AuthorizedPhoto circular={className.includes("rounded-full")} src={src} profileId={profileId} alt={name} className={className} loading="lazy" decoding="async" />;
}
