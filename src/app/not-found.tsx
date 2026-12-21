import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-muted">
        Go to the{" "}
        <Link className="font-medium text-primary underline" href="/">
          home page
        </Link>{" "}
        or use the menu above.
      </p>
    </div>
  );
}
