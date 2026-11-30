import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import {
  backupHealth,
  listBackupFiles,
  listBackupJobs,
  OVERDUE_HOURS,
} from "@/services/backup";
import { AutoBackupPanel } from "./auto-backup-panel";
import { BackupManager } from "./backup-manager";

export const metadata: Metadata = { title: "สำรองและกู้คืนข้อมูล" };

export default async function BackupPage() {
  await requireActor("backup:manage");
  const [files, jobs, health] = await Promise.all([
    listBackupFiles(),
    listBackupJobs(),
    backupHealth(),
  ]);
  return (
    <>
      <PageHeader
        title="สำรองและกู้คืนข้อมูล"
        description="ไฟล์สำรองเก็บไว้บนเซิร์ฟเวอร์ รวมข้อมูลทุกตารางและไฟล์แนบ"
        help="ระบบสำรองเองทุกวัน 12:00 และ 17:30 และคัดลอกไปโฟลเดอร์สำเนาที่ตั้งไว้ ถ้าไม่ได้สำรองเกิน 2 วัน ผู้ดูแลจะได้รับแจ้งเตือน ระบบเก็บไฟล์สำรองปกติล่าสุด 30 ไฟล์ (ทั้งในเครื่องและในโฟลเดอร์สำเนา)"
      />
      <AutoBackupPanel
        health={{
          ...health,
          overdueHours: OVERDUE_HOURS,
          lastOk: health.lastOk
            ? { ...health.lastOk, at: health.lastOk.at.toISOString() }
            : null,
          lastAuto: health.lastAuto
            ? { ...health.lastAuto, at: health.lastAuto.at.toISOString() }
            : null,
        }}
      />
      <BackupManager
        files={files.map((f) => ({
          fileName: f.fileName,
          sizeBytes: f.sizeBytes,
          modifiedAt: f.modifiedAt.toISOString(),
        }))}
        jobs={jobs.map((j) => ({
          id: j.id,
          kind: j.kind,
          status: j.status,
          fileName: j.fileName,
          actorName: j.actorName,
          startedAt: j.startedAt.toISOString(),
          finishedAt: j.finishedAt?.toISOString() ?? null,
          error: (j.detail as { error?: string } | null)?.error ?? null,
        }))}
      />
    </>
  );
}
