"use client";

/**
 * Last-resort page when the app layout itself fails (for example the database is not reachable while
 * checking the login). Has its own <html>, so it uses plain styles.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="th">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", margin: 0, background: "#F5F6F8" }}>
        <div style={{ maxWidth: 420, padding: 24, textAlign: "center", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8 }}>
          <h1 style={{ fontSize: 18, margin: "0 0 8px" }}>ระบบยังไม่พร้อมใช้งาน</h1>
          <p style={{ fontSize: 14, color: "#475569", margin: "0 0 16px" }}>
            ระบบอาจกำลังเริ่มทำงาน หรือฐานข้อมูลยังไม่ได้เปิด กรุณารอสักครู่แล้วกด “โหลดใหม่” ถ้ายังไม่ได้ ให้ดับเบิลคลิกไอคอน “EquipManage” บนหน้าจอเครื่องหลัก
          </p>
          {error.digest && <p style={{ fontSize: 12, color: "#94a3b8", fontFamily: "monospace" }}>รหัสอ้างอิง: {error.digest}</p>}
          <button onClick={() => window.location.reload()} style={{ padding: "8px 16px", borderRadius: 6, border: 0, background: "#F97316", color: "#fff", fontSize: 14, cursor: "pointer" }}>
            โหลดใหม่
          </button>
        </div>
      </body>
    </html>
  );
}
