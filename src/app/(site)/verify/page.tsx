import { CertificateVerifyClient } from "@/components/CertificateVerifyClient";

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;
  return <CertificateVerifyClient initialId={id ?? ""} />;
}
