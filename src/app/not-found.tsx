import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-[1180px] flex-1 px-5 py-16 lg:px-8">
      <p className="eyebrow">404</p>
      <h1 className="mt-3 font-sans text-3xl">Page not found</h1>
      <Link className="mt-5 inline-block text-sm underline underline-offset-4" href="/discover">Return to discovery</Link>
    </main>
  );
}
