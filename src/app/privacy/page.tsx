import type { Metadata } from "next";
import { getPublicPrivacyNoticeData } from "@/actions/org.actions";
import { PrivacyNoticeClient } from "@/components/privacy/PrivacyNoticeClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Privacy Notice",
  description:
    "Digital Personal Data Protection (DPDP) Act 2023 Privacy Notice for Mahallu members.",
};

export default async function PrivacyNoticePage() {
  const org = await getPublicPrivacyNoticeData();
  return <PrivacyNoticeClient org={org} />;
}
