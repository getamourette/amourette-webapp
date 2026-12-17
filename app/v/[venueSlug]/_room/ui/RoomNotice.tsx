// Transient error, floated below the chrome so nothing shifts layout.
export function RoomNotice({ message, testId }: { message: string; testId?: string }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[150px] z-20 flex justify-center px-5">
      <p role="status" data-testid={testId} className="night-pill pointer-events-auto rounded-full bg-velvet/80 px-3 py-1.5 text-blush backdrop-blur">
        {message}
      </p>
    </div>
  );
}
