/** Printouts are always black on white: drop night mode before the page paints (the cookie stays for the app). */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.removeAttribute('data-theme')" }} />
      {children}
    </>
  );
}
