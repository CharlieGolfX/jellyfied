import { Tv } from 'lucide-react';
import type { IptvChannel } from '@/iptv/playlist';
import { Img } from '@/components/ui/States';

export function ChannelLogo({ channel }: { channel: IptvChannel }) {
  return (
    <span className="relative flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded bg-base-800 text-faint">
      <Img
        src={channel.logo}
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-contain p-1"
        fallback={<Tv size={20} />}
      />
    </span>
  );
}
