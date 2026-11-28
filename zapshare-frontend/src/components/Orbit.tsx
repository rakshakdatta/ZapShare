import { Laptop, Smartphone, User } from 'lucide-react';
import type { Device } from '@/lib/transfer';

// How many devices fit around the circle before the rest are listed below it.
const orbitLimit = 6;
const colors = ['bg-[#cecbf6] text-[#26215c]', 'bg-[#9fe1cb] text-[#04342c]', 'bg-[#b5d4f4] text-[#042c53]', 'bg-[#f5c4b3] text-[#4a1b0c]'];

type Props = {
  devices: Device[];
  disabled: boolean;
  onConnect: (device: Device) => void;
};

// Spread devices evenly around "You", starting at the top left.
function position(index: number, count: number) {
  const angle = ((-145 + (index * 360) / Math.max(count, 2)) * Math.PI) / 180;
  return { left: `${50 + 36 * Math.cos(angle)}%`, top: `${50 + 37 * Math.sin(angle)}%` };
}

function DeviceButton({ device, color, disabled, onConnect }: { device: Device; color: string } & Omit<Props, 'devices'>) {
  // Guests have no profile, so they appear as a person.
  const Icon = device.guest ? User : device.kind === 'phone' ? Smartphone : Laptop;
  return (
    <button
      type="button"
      disabled={disabled || device.busy}
      onClick={() => onConnect(device)}
      aria-label={`Connect to ${device.name}${device.guest ? ', guest' : ''}`}
      className="group flex w-28 flex-col items-center gap-1.5 rounded-xl text-center text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-55"
    >
      <span className={`grid size-16 place-items-center rounded-full transition-transform group-enabled:group-hover:scale-110 motion-reduce:transition-none sm:size-20 ${color}`}>
        <Icon size={28} aria-hidden="true" />
      </span>
      <span className="line-clamp-2 leading-tight wrap-anywhere">{device.name}</span>
      {(device.busy || device.guest) && <span className="-mt-1 text-xs text-muted">{device.busy ? 'Busy' : 'Guest'}</span>}
    </button>
  );
}

export default function Orbit({ devices, disabled, onConnect }: Props) {
  const around = devices.slice(0, orbitLimit);
  const rest = devices.slice(orbitLimit);

  return (
    <>
      <div className="relative mx-auto h-[400px] w-full max-w-[680px] overflow-hidden sm:h-[440px]">
        {[170, 300, 440].map((size) => (
          <span
            key={size}
            aria-hidden="true"
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-outline"
            style={{ width: size, height: size }}
          />
        ))}
        {devices.length === 0 && (
          <span aria-hidden="true" className="zap-pulse absolute top-1/2 left-1/2 size-[300px] rounded-full border-2 border-accent" />
        )}
        <span className="absolute top-1/2 left-1/2 grid size-20 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-accent-surface font-semibold text-accent">
          You
        </span>
        <ul aria-label="Nearby devices">
          {around.map((device, index) => (
            <li key={device.code} className="absolute -translate-x-1/2 -translate-y-1/2" style={position(index, around.length)}>
              <DeviceButton device={device} color={colors[index % colors.length]} disabled={disabled} onConnect={onConnect} />
            </li>
          ))}
        </ul>
      </div>
      {rest.length > 0 && (
        <ul aria-label="More devices" className="flex flex-wrap justify-center gap-3">
          {rest.map((device, index) => (
            <li key={device.code}>
              <DeviceButton device={device} color={colors[index % colors.length]} disabled={disabled} onConnect={onConnect} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
