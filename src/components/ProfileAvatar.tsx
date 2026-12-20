import { useState } from "react";
import type { ImgHTMLAttributes } from "react";
import { profileContent } from "../content/siteContent";

const bundledAvatar = `${import.meta.env.BASE_URL}icon-192.png`;

type ProfileAvatarProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src">;

/** Remote profile photo, falling back once to the bundled icon if it fails to load. */
export function ProfileAvatar({ onError, ...props }: ProfileAvatarProps) {
  const [failed, setFailed] = useState(false);

  return (
    <img
      {...props}
      src={failed ? bundledAvatar : profileContent.avatarUrl}
      onError={(event) => {
        setFailed(true);
        onError?.(event);
      }}
    />
  );
}
