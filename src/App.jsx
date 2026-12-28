import { useEffect, useRef, useState } from 'react';
import logo from './assets/evoke-logo.png';
import { ditherPhoto } from './ditherPhoto.js';

const reasons = ['Tour', 'Interview', 'Observation', 'Meeting', 'Maintenance', 'Other'];

// 36 x 44 mm photo at the label printer's 300 dpi
const PHOTO_WIDTH_PX = Math.round(36 / 25.4 * 300);
const PHOTO_HEIGHT_PX = Math.round(44 / 25.4 * 300);

function BadgePhoto({ photo, onReady }) {
  const [source, setSource] = useState(null);
  const [dithered, setDithered] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSource(null);
    ditherPhoto(photo, { width: PHOTO_WIDTH_PX, height: PHOTO_HEIGHT_PX })
      .then(url => {
        if (cancelled) return;
        setDithered(true);
        setSource(url);
      })
      .catch(() => {
        if (cancelled) return;
        setDithered(false);
        setSource(photo);
      });
    return () => { cancelled = true; };
  }, [photo]);

  if (!source) return null;
  return <img className={`badge-photo${dithered ? ' badge-photo-dithered' : ''}`} src={source} alt="Badge photo" onLoad={onReady} />;
}

function Field({ label, name, type = 'text', autoComplete = 'off', maxLength = 120, ...props }) {
  return <label>{label}<input name={name} type={type} autoComplete={autoComplete} maxLength={maxLength} required {...props} /></label>;
}

function Pin() {
  return <Field label="4-digit PIN" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} />;
}

function NameFields() {
  return <><Field label="First name" name="first" /><Field label="Last name" name="last" /></>;
}

function PhotoCapture({ photo, onPhoto, busy }) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const video = useRef(null);
  const stream = useRef(null);
  const mounted = useRef(false);

  function stopCamera() {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    setCameraOpen(false);
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
    };
  }, []);

  useEffect(() => {
    if (cameraOpen && video.current && stream.current) video.current.srcObject = stream.current;
  }, [cameraOpen]);

  async function startCamera() {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is unavailable. Ask the front desk for help.');
      return;
    }
    setStarting(true);
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      if (!mounted.current) {
        next.getTracks().forEach(track => track.stop());
        return;
      }
      stream.current = next;
      setCameraOpen(true);
    } catch {
      if (mounted.current) setCameraError('Unable to access the camera. Allow camera access or ask the front desk for help.');
    } finally {
      if (mounted.current) setStarting(false);
    }
  }

  function takePhoto() {
    if (!video.current?.videoWidth || !video.current.videoHeight) {
      setCameraError('The camera is not ready yet. Please try again.');
      return;
    }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1024 / Math.max(video.current.videoWidth, video.current.videoHeight));
    canvas.width = Math.round(video.current.videoWidth * scale);
    canvas.height = Math.round(video.current.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      setCameraError('Unable to capture the photo. Ask the front desk for help.');
      return;
    }
    context.drawImage(video.current, 0, 0, canvas.width, canvas.height);
    onPhoto(canvas.toDataURL('image/jpeg', 0.85));
    stopCamera();
    setCameraError('');
  }

  return <section className="photo-capture" aria-label="Badge photo">
    <h2>Badge photo</h2>
    <p>A photo is required for your badge. It is not saved with your visit.</p>
    {cameraError && <p className="error" role="alert">{cameraError}</p>}
    {photo && !cameraOpen && <img className="photo-preview" src={photo} alt="Your badge photo" />}
    {cameraOpen && <video className="photo-preview" ref={video} autoPlay playsInline muted aria-label="Camera preview" />}
    {cameraOpen
      ? <button type="button" onClick={takePhoto} disabled={busy}>Take photo</button>
      : <button type="button" className="secondary" onClick={startCamera} disabled={busy || starting}>{starting ? 'Opening camera…' : photo ? 'Retake photo' : 'Open camera'}</button>}
  </section>;
}

export default function App({ api, onSwitchAccount }) {
  const [page, setPage] = useState('home');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [badge, setBadge] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [photoReady, setPhotoReady] = useState(false);
  const [notice, setNotice] = useState('');
  const request = useRef(null);

  function go(next) {
    setError('');
    setNotice('');
    setBadge(null);
    setPhoto(null);
    setPhotoReady(false);
    request.current = null;
    setPage(next);
  }

  useEffect(() => {
    if (page === 'home' || busy) return;
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => go('home'), 120_000);
    };
    const events = ['pointerdown', 'keydown'];
    events.forEach(event => window.addEventListener(event, reset));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach(event => window.removeEventListener(event, reset));
    };
  }, [page, busy]);

  async function submit(event, action, next) {
    event.preventDefault();
    if (busy) return;
    if (next === 'badge' && !photo) {
      setError('Please take a badge photo before checking in.');
      return;
    }
    setBusy(true);
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (action.endsWith('checkin')) {
      request.current ||= crypto.randomUUID();
      values.requestId = request.current;
    }
    try {
      const result = await api(action, values);
      request.current = null;
      setNotice('');
      if (next === 'badge') {
        setBadge(result);
        setPage('badge');
      } else if (action === 'register') {
        setPage('provider-checkin');
        setNotice('Registration complete. Enter your PIN and client initials to check in.');
      } else {
        setPage('done');
      }
    } catch (err) {
      setError((err instanceof Error ? err.message : 'Something went wrong.') +
        (action === 'register' && !(err instanceof Error && err.message.includes('PIN is unavailable'))
          ? ' If registration may have completed, ask the front desk before registering again.' : ''));
    } finally {
      setBusy(false);
    }
  }

  const titles = {
    home: 'Welcome to Evoke',
    visitor: 'Visitor',
    provider: 'Outside provider',
    register: 'Provider registration',
    'provider-checkin': 'Provider check-in',
    'provider-checkout': 'Provider checkout',
    'visitor-checkin': 'Visitor check-in',
    'visitor-checkout': 'Visitor checkout',
    badge: 'You are checked in',
    done: 'Thank you',
  };

  return <>
    <main className="card screen">
      <header><img className="brand-logo" src={logo} alt="Evoke Behavioral Health" /><h1>{titles[page]}</h1></header>
      {page === 'home' && <><p>Please choose how you are visiting today.</p><div className="actions">
        <button onClick={() => go('provider')}>Outside provider</button>
        <button onClick={() => go('visitor')}>Visitor</button>
      </div><button className="back" onClick={onSwitchAccount}>Staff: switch account</button></>}
      {page === 'provider' && <div className="actions">
        <button onClick={() => go('provider-checkin')}>Check in</button>
        <button onClick={() => go('provider-checkout')}>Check out</button>
        <button className="secondary" onClick={() => go('register')}>Register as a provider</button>
      </div>}
      {page === 'visitor' && <div className="actions">
        <button onClick={() => go('visitor-checkin')}>Check in</button>
        <button onClick={() => go('visitor-checkout')}>Check out</button>
      </div>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {page === 'register' && <form onSubmit={e => submit(e, 'register')}>
        <Field label="Full name" name="name" />
        <Field label="Email" name="email" type="email" maxLength={254} />
        <Field label="Company" name="company" />
        <Pin />
        <p>Choose a PIN you can remember. If it is already in use, choose another.</p>
        <button disabled={busy}>{busy ? 'Please wait…' : 'Register'}</button>
      </form>}
      {page === 'provider-checkin' && <form onSubmit={e => submit(e, 'provider-checkin', 'badge')} onChange={() => { request.current = null; }}>
        <Pin /><Field label="Client initials for this visit" name="initials" maxLength={100} />
        <PhotoCapture photo={photo} onPhoto={setPhoto} busy={busy} />
        <button disabled={busy || !photo}>{busy ? 'Please wait…' : 'Check in'}</button>
      </form>}
      {page === 'provider-checkout' && <form onSubmit={e => submit(e, 'provider-checkout')}><Pin /><button disabled={busy}>{busy ? 'Please wait…' : 'Check out'}</button></form>}
      {page === 'visitor-checkin' && <form onSubmit={e => submit(e, 'visitor-checkin', 'badge')} onChange={() => { request.current = null; }}>
        <NameFields />
        <label>Reason for visit<select name="reason" required defaultValue=""><option value="" disabled>Choose a reason</option>{reasons.map(reason => <option key={reason}>{reason}</option>)}</select></label>
        <PhotoCapture photo={photo} onPhoto={setPhoto} busy={busy} />
        <button disabled={busy || !photo}>{busy ? 'Please wait…' : 'Check in'}</button>
      </form>}
      {page === 'visitor-checkout' && <form onSubmit={e => submit(e, 'visitor-checkout')}><NameFields /><button disabled={busy}>{busy ? 'Please wait…' : 'Check out'}</button></form>}
      {page === 'badge' && badge && <><p>Thank you. Please print your badge and wear it while visiting.</p><div className="actions"><button onClick={() => window.print()} disabled={!photoReady}>{photoReady ? 'Print badge' : 'Preparing badge…'}</button><button className="secondary" onClick={() => go('home')}>Done</button></div><p>If printing fails, ask the front desk. Your check-in is saved.</p></>}
      {page === 'done' && <><p>You have checked out.</p><button onClick={() => go('home')}>Done</button></>}
      {page !== 'home' && page !== 'badge' && page !== 'done' && <button className="back" disabled={busy} onClick={() => go('home')}>Cancel and return to welcome</button>}
    </main>
    {badge && <div className="badge">
      <div className={`badge-type${badge.type.length > 10 ? ' badge-type-long' : ''}`}>{badge.type}</div>
      <div className="badge-details">
        <div className="badge-info">
          <div className={`badge-name${badge.name.length > 18 ? ' badge-name-long' : ''}`}>{badge.name}</div>
          <div className="badge-date">{badge.date.slice(5, 7)}/{badge.date.slice(8, 10)}/{badge.date.slice(0, 4)}</div>
          <img className="badge-logo" src={logo} alt="Evoke Behavioral Health" />
        </div>
        {photo && <BadgePhoto photo={photo} onReady={() => setPhotoReady(true)} />}
      </div>
    </div>}
  </>;
}
