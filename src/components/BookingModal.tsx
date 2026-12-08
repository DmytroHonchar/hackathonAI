import { useState, useMemo, useRef, useEffect } from 'react';
import { X, MapPin, Search, Star, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';
import type { Provider } from '../lib/types';
import { categoryMeta, providerPhoto } from '../lib/categories';

interface BookingModalProps {
  provider: Provider;
  onClose: () => void;
  onBooked: (bookingId: string) => void;
}

function generateDateOptions() {
  const options: { value: string; day: string; date: string }[] = [];
  const now = new Date();
  for (let i = 0; i < 14; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    // Local date (toISOString would give the UTC date, which is wrong late at night in summer).
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const day = i === 0 ? 'Today' : i === 1 ? 'Tmrw' : d.toLocaleDateString('en-GB', { weekday: 'short' });
    const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    options.push({ value, day, date });
  }
  return options;
}

const TIME_SLOTS = [
  { value: '08:00', label: '8 AM' }, { value: '09:00', label: '9 AM' },
  { value: '10:00', label: '10 AM' }, { value: '11:00', label: '11 AM' },
  { value: '12:00', label: '12 PM' }, { value: '13:00', label: '1 PM' },
  { value: '14:00', label: '2 PM' }, { value: '15:00', label: '3 PM' },
  { value: '16:00', label: '4 PM' }, { value: '17:00', label: '5 PM' },
  { value: '18:00', label: '6 PM' },
];

export default function BookingModal({ provider, onClose, onBooked }: BookingModalProps) {
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [addressSuggestions, setAddressSuggestions] = useState<Array<{ display_name: string }>>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dateOptions = useMemo(generateDateOptions, []);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const isPast = (date: string, time: string) => new Date(`${date}T${time}`).getTime() < Date.now() + 30 * 60_000;
  // Today is only offered if at least one slot is still ahead.
  const availableDates = dateOptions.filter((d, i) => i > 0 || TIME_SLOTS.some((t) => !isPast(d.value, t.value)));
  const cat = categoryMeta(provider.category);

  function handleAddressInput(value: string) {
    setAddress(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!value.trim() || value.trim().length < 3) {
      setAddressSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(value)}&format=json&limit=5&addressdetails=1`,
          { headers: { 'User-Agent': 'ManosApp/1.0' } }
        );
        if (!res.ok) return;
        const data = await res.json();
        setAddressSuggestions(data);
        setShowSuggestions(data.length > 0);
      } catch {
        setAddressSuggestions([]);
        setShowSuggestions(false);
      }
    }, 300);
  }

  function selectAddress(suggestion: { display_name: string }) {
    // Search results often drop the house number the user typed ("12 Smithdown Road"): keep it.
    const houseNumber = address.trim().match(/^(\d+[a-zA-Z]?)\b/)?.[1];
    const picked = suggestion.display_name;
    setAddress(houseNumber && !picked.startsWith(houseNumber) ? `${houseNumber} ${picked}` : picked);
    setShowSuggestions(false);
    setAddressSuggestions([]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!selectedDate || !selectedTime || !address) {
      setError('Please pick a date, a time and enter your address.');
      return;
    }
    setLoading(true);
    try {
      const scheduledFor = new Date(`${selectedDate}T${selectedTime}`).toISOString();
      const data = await api<{ id: string }>('/bookings', {
        body: { provider_id: provider.id, scheduled_for: scheduledFor, address, notes: notes || null },
      });
      onBooked(data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="booking-title" onCancel={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} className="fixed inset-0 m-0 h-full w-full max-w-none max-h-none bg-transparent p-0 open:flex items-end sm:items-center justify-center sm:p-4 backdrop:bg-ink/40 backdrop:backdrop-blur-sm">
      <div
        className="bg-canvas w-full sm:max-w-md rounded-t-4xl sm:rounded-4xl shadow-lift max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 bg-canvas/95 backdrop-blur border-b border-line px-5 py-4 flex items-center gap-3 z-10">
          <img src={providerPhoto(provider)} alt="" className="w-11 h-11 rounded-2xl object-cover bg-sand" />
          <div className="flex-1 min-w-0">
            <h2 id="booking-title" className="text-ink font-semibold flex items-center gap-1 truncate">
              {provider.name}
            </h2>
            <p className="text-ink-soft text-xs flex items-center gap-2">
              <span className={cat.tintText + ' font-semibold'}>{cat.label}</span>
              <span className="flex items-center gap-0.5"><Star size={11} className="text-marigold fill-marigold" />{Number(provider.rating).toFixed(1)}</span>
              · from £{provider.price_from}/h
            </p>
          </div>
          <button aria-label="Close booking form" onClick={onClose} className="w-9 h-9 rounded-full bg-sand grid place-items-center text-ink-soft hover:text-ink transition-colors"><X size={18} /></button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-5">
          {/* Date */}
          <div>
            <label className="text-ink font-semibold text-sm mb-2.5 block">Pick a day</label>
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
              {availableDates.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => { setSelectedDate(d.value); if (selectedTime && isPast(d.value, selectedTime)) setSelectedTime(''); }}
                  className={`flex-shrink-0 w-16 py-2.5 rounded-2xl border text-center transition-all ${
                    selectedDate === d.value ? 'bg-clay text-white border-clay shadow-clay' : 'bg-surface border-line hover:border-line-strong'
                  }`}
                >
                  <span className={`block text-[11px] font-semibold ${selectedDate === d.value ? 'text-white/80' : 'text-ink-faint'}`}>{d.day}</span>
                  <span className={`block text-sm font-bold ${selectedDate === d.value ? 'text-white' : 'text-ink'}`}>{d.date}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Time */}
          <div>
            <label className="text-ink font-semibold text-sm mb-2.5 block">Choose a time</label>
            <div className="grid grid-cols-4 gap-2">
              {TIME_SLOTS.map((t) => {
                const past = selectedDate ? isPast(selectedDate, t.value) : false;
                return (
                <button
                  key={t.value}
                  type="button"
                  disabled={past}
                  onClick={() => setSelectedTime(t.value)}
                  className={`py-2.5 rounded-2xl border text-sm font-semibold transition-all disabled:opacity-35 disabled:line-through disabled:cursor-not-allowed ${
                    selectedTime === t.value ? 'bg-clay text-white border-clay shadow-clay' : 'bg-surface border-line text-ink-soft hover:border-line-strong'
                  }`}
                >
                  {t.label}
                </button>
                );
              })}
            </div>
          </div>

          {/* Address */}
          <div>
            <label className="text-ink font-semibold text-sm mb-2.5 block">Where’s the job?</label>
            <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setShowSuggestions(false); }}>
              <div className="flex items-center gap-2 field !py-3">
                <Search size={15} className="text-ink-faint flex-shrink-0" />
                <input
                  type="text"
                  value={address}
                  onChange={(e) => handleAddressInput(e.target.value)}
                  onFocus={() => addressSuggestions.length > 0 && setShowSuggestions(true)}
                  aria-label="Job address"
                  onKeyDown={(e) => { if (e.key === 'Escape' && showSuggestions) { e.preventDefault(); e.stopPropagation(); setShowSuggestions(false); } }}
                  placeholder="Search your address…"
                  className="bg-transparent text-ink text-sm placeholder:text-ink-faint focus:outline-none flex-1 min-w-0"
                  required
                />
              </div>
              {showSuggestions && addressSuggestions.length > 0 && (
                <div className="mt-1 bg-surface border border-line rounded-2xl overflow-hidden shadow-soft max-h-48 overflow-y-auto">
                  {addressSuggestions.map((s, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => selectAddress(s)}
                      className="w-full text-left px-3 py-2.5 text-sm text-ink-soft hover:bg-sand hover:text-ink transition-colors border-b border-line last:border-b-0 flex items-start gap-2"
                    >
                      <MapPin size={12} className="text-ink-faint mt-0.5 flex-shrink-0" />
                      <span className="line-clamp-2">{s.display_name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="text-ink font-semibold text-sm mb-2.5 block">Anything they should know? <span className="text-ink-faint font-normal">(optional)</span></label>
            <textarea
              aria-label="Job notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. leak under the kitchen sink, access via back door…"
              rows={3}
              className="field resize-none"
            />
          </div>

          {error && <p role="alert" className="text-coral text-sm bg-coral-tint border border-coral/20 rounded-2xl px-3 py-2.5">{error}</p>}

          <div className="flex items-center justify-between gap-3 pt-1">
            <div>
              <p className="text-ink-faint text-xs">Hourly rate from</p>
              <p className="text-ink font-display text-2xl font-semibold">£{provider.price_from}/h</p>
            </div>
            <button type="submit" disabled={loading} className="btn-clay flex-1 py-3.5 text-base">
              {loading ? 'Booking…' : <>Confirm booking <CheckCircle2 size={18} /></>}
            </button>
          </div>
          <p className="text-ink-faint text-xs text-center -mt-1">Demo booking: no payment is taken.</p>
        </form>
      </div>
    </dialog>
  );
}
