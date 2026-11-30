"use client";

import { Fragment, type ReactNode } from "react";
import { GUIDE, type GuideSection } from "@/app/(app)/settings/guide/guide-content";
import {
  CHAPTER_TITLE,
  EXTRAS,
  HANDOVER,
  MANUAL_DATE,
  MENU_TABLE,
  REQUIRED_FIELDS,
  ROLE_TABLE,
  WORKFLOW,
  type ManExtra,
  type ManNote,
  type ManTable,
} from "./manual-data";
import { ReadButton, ReaderBar } from "./reader";
import "./manual.css";

/*
 * The full user manual, laid out like a printed handbook: cover, card contents, a blue banner per chapter,
 * numbered steps (2.1.3), button chips, screenshots with captions, note boxes and reference tables.
 * The step text comes from the in-app GUIDE so both stay in step; screenshots and tables come from manual-data.
 * Rendered in the browser (like the guide page) because this much server-rendered text stalls client navigation.
 */

/** “Quoted” UI labels become button chips; a leading "เมนู → เมนู:" path becomes chips too; "หัวข้อ: ..." gets a bold lead. */
function rich(text: string): ReactNode {
  let lead: ReactNode = null;
  let rest = text;
  const path = /^([^:“”]{2,70}?→[^:“”]{1,70}):\s+/.exec(text);
  const label = !path && /^([^:“”→]{2,48}):\s+/.exec(text);
  if (path) {
    lead = (
      <>
        {path[1].split("→").map((p, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="man-arrow">→</span>}
            <span className="man-chip">{p.trim()}</span>
          </Fragment>
        ))}{" "}
      </>
    );
    rest = text.slice(path[0].length);
  } else if (label && !/^https?$/.test(label[1])) {
    lead = <b>{label[1]}: </b>;
    rest = text.slice(label[0].length);
  }
  const parts = rest.split(/(“[^”]{1,60}”)/g);
  return (
    <>
      {lead}
      {parts.map((p, i) => (p.startsWith("“") && p.endsWith("”") ? <span key={i} className="man-chip">{p.slice(1, -1)}</span> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

const NOTE_ICON: Record<ManNote["kind"], string> = { info: "i", tip: "✓", warn: "!", deny: "✕" };
const NOTE_TITLE: Record<ManNote["kind"], string> = { info: "ข้อควรรู้", tip: "เคล็ดลับ", warn: "ข้อควรระวัง", deny: "ห้ามทำ" };

function Note({ n }: { n: ManNote }) {
  return (
    <div className={`man-note man-note-${n.kind}`}>
      <p className="man-note-title">
        <span className="man-note-icon" aria-hidden="true">{NOTE_ICON[n.kind]}</span>
        {n.title ?? NOTE_TITLE[n.kind]}
      </p>
      {n.items.length === 1 ? <p>{rich(n.items[0])}</p> : <ul>{n.items.map((t) => <li key={t}>{rich(t)}</li>)}</ul>}
    </div>
  );
}

function Table({ t }: { t: ManTable }) {
  return (
    <div className="man-table-wrap">
      {t.title && <p className="man-table-title">{t.title}</p>}
      <table className="man-table">
        {t.widths && (
          <colgroup>
            {t.widths.map((w, i) => <col key={i} style={{ width: w }} />)}
          </colgroup>
        )}
        <thead>
          <tr>{t.head.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {t.rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j}>{j === 0 ? <b>{c}</b> : rich(c)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Chapter({ id, num, title, children }: { id: string; num: string; title: string; children: ReactNode }) {
  return (
    <section className="man-chapter" id={`man-${id}`}>
      <h2 className="man-banner">
        <span className="man-banner-num">{num}</span>
        {title}
      </h2>
      <div className="man-listen">
        <ReadButton scope="chapter" label={`บทที่ ${num} ${title}`} text="ฟังเสียงอ่านทั้งบท" />
      </div>
      {children}
    </section>
  );
}

/** Topic title; with `listen` it gets a ▶ button that reads this topic (its wrapper carries data-topic). */
const H3 = ({ children, listen }: { children: ReactNode; listen?: string }) => (
  <h3 className="man-h3">
    <span className="man-h3-text">{children}</span>
    {listen && <ReadButton scope="topic" label={listen} />}
  </h3>
);
const Steps = ({ prefix, steps }: { prefix: string; steps: ReactNode[] }) => (
  <ol className="man-steps">
    {steps.map((s, i) => (
      <li key={i}>
        <span className="man-step-num">{prefix}.{i + 1}</span>
        <div className="man-step-text" data-prefix={`ข้อ ${i + 1}.`}>
          {s}
        </div>
      </li>
    ))}
  </ol>
);

type Toc = { id: string; num: string; title: string };

/** Figures are numbered per chapter (รูปที่ 8.2) so a chapter shown alone reads the same as in the full manual. */
const makeFig = (ch: string) => {
  let n = 0;
  return (img: string, caption: string) => {
    n += 1;
    return (
      <figure className="man-fig" key={img}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/manual/img/${img}.jpg`} alt={caption} loading="lazy" />
        <figcaption>
          รูปที่ {ch}.{n} {caption}
        </figcaption>
      </figure>
    );
  };
};

const SECTIONS = GUIDE.filter((s) => s.id !== "faq");
const FAQ = GUIDE.find((s) => s.id === "faq");
const FIRST = 2; // chapter number of the first GUIDE section (i = introduction, 1 = general information)

function guideChapter(s: GuideSection, n: number) {
  const figure = makeFig(String(n));
  const ex = EXTRAS[s.id] ?? [];
  const after = (title: string) => ex.filter((x) => x.topic && title.startsWith(x.topic));
  const extrasBlock = (x: ManExtra, key: string) => (
    <Fragment key={key}>
      {x.figs?.map((f) => figure(f.img, f.caption))}
      {x.tables?.map((t, i) => <Table key={i} t={t} />)}
      {x.notes?.map((nt, i) => <Note key={i} n={nt} />)}
    </Fragment>
  );
  return (
    <Chapter key={s.id} id={s.id} num={String(n)} title={CHAPTER_TITLE[s.id] ?? s.title}>
      <p className="man-p">
        {s.summary}
        {s.href && (
          <>
            {" "}เข้าจากเมนู <span className="man-chip">{s.title.replace(/ (.*)$/, "")}</span> ที่แถบด้านซ้าย
          </>
        )}
      </p>
      {ex.filter((x) => !x.topic).map((x, i) => extrasBlock(x, `top${i}`))}
      {s.topics.map((t, k) => (
        <div key={t.title} data-topic>
          <H3 listen={`${n}.${k + 1} ${t.title}`}>
            {n}.{k + 1} {t.title}
          </H3>
          <Steps prefix={`${n}.${k + 1}`} steps={t.steps.map(rich)} />
          {after(t.title).map((x, i) => extrasBlock(x, `${k}-${i}`))}
        </div>
      ))}
      {s.tips && s.tips.length > 0 && <Note n={{ kind: "info", items: s.tips }} />}
    </Chapter>
  );
}

/** Manual chapter for a page (by its menu path), used by the header "วิธีใช้" panel; null when no chapter covers it. */
export function manualChapterFor(href: string): { id: string; num: number; title: string } | null {
  const i = SECTIONS.findIndex((s) => s.href === href);
  return i < 0 ? null : { id: SECTIONS[i].id, num: FIRST + i, title: CHAPTER_TITLE[SECTIONS[i].id] ?? SECTIONS[i].title };
}

export function ManualChapter({ id }: { id: string }) {
  const i = SECTIONS.findIndex((s) => s.id === id);
  if (i < 0) return null;
  return (
    <article className="man-doc man-panel">
      {guideChapter(SECTIONS[i], FIRST + i)}
      <ReaderBar />
    </article>
  );
}

export function ManualDoc({ company, logo }: { company: string; logo: string }) {
  const figure = makeFig("1");
  const sections = SECTIONS;
  const faq = FAQ;
  const toc: Toc[] = [
    { id: "intro", num: "i", title: "คำนำและวิธีใช้คู่มือ" },
    { id: "general", num: "1", title: "ข้อมูลทั่วไปของระบบ" },
    ...sections.map((s, i) => ({ id: s.id, num: String(FIRST + i), title: CHAPTER_TITLE[s.id] ?? s.title })),
    ...(faq ? [{ id: "faq", num: String(FIRST + sections.length), title: CHAPTER_TITLE.faq }] : []),
    { id: "app-a", num: "ก", title: "ภาคผนวก ก ช่องที่ต้องกรอกในแต่ละแบบฟอร์ม" },
    { id: "app-b", num: "ข", title: "ภาคผนวก ข แบบบันทึกส่งมอบงาน" },
  ];

  return (
    <article className="man-doc">
      {/* ---------- cover ---------- */}
      <section className="man-cover">
        <div className="man-cover-bar" aria-hidden="true" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt="" className="man-cover-logo" />
        <p className="man-cover-company">{company}</p>
        <h1 className="man-cover-title">
          คู่มือการใช้งาน
          <span>ระบบบริหารทรัพย์สิน EquipManage</span>
        </h1>
        <p className="man-cover-desc">
          ฉบับละเอียดสำหรับผู้ใช้งานและผู้รับช่วงงานต่อ ทำตามลำดับตั้งแต่การตั้งค่าครั้งแรก ทะเบียนอุปกรณ์ วัสดุสิ้นเปลือง การเบิกจ่าย
          การยืม-คืน งานซ่อม ยานพาหนะ การจัดซื้อ รายงาน จนถึงการสำรองข้อมูลและวิธีแก้ไขเมื่อระบบมีปัญหา
        </p>
        <dl className="man-cover-info">
          <dt>ฉบับวันที่</dt>
          <dd>{MANUAL_DATE}</dd>
          <dt>ใช้กับระบบ</dt>
          <dd>EquipManage เวอร์ชัน 1.0</dd>
          <dt>ผู้ใช้คู่มือ</dt>
          <dd>ผู้ดูแลระบบ ผู้จัดการ เจ้าหน้าที่คลัง/จัดซื้อ/ทะเบียนอุปกรณ์ ช่าง และพนักงาน</dd>
        </dl>
      </section>

      {/* ---------- contents ---------- */}
      <section className="man-toc-page">
        <h2 className="man-toc-head">สารบัญ</h2>
        <nav className="man-toc" aria-label="สารบัญคู่มือ">
          {toc.map((t) => (
            <a key={t.id} href={`#man-${t.id}`} className="man-toc-card">
              <span className="man-toc-num">{t.num}</span>
              {t.title}
            </a>
          ))}
        </nav>
      </section>

      {/* ---------- i: introduction ---------- */}
      <Chapter id="intro" num="i" title="คำนำและวิธีใช้คู่มือ">
        <p className="man-p">
          คู่มือฉบับนี้จัดทำขึ้นเพื่ออธิบายวิธีใช้งาน <b>ระบบ EquipManage</b> ของ{company} ตั้งแต่การเข้าสู่ระบบ การตั้งค่าครั้งแรก
          การบันทึกอุปกรณ์และวัสดุ การเบิกจ่าย การยืม-คืน งานซ่อม ยานพาหนะ การจัดซื้อ รายงาน ไปจนถึงการสำรองข้อมูลและการแก้ไขปัญหา
          โดยเรียงเนื้อหาตามลำดับการทำงานจริง เพื่อให้ผู้รับช่วงงานต่อสามารถใช้งานได้ทันที
        </p>
        <p className="man-p">
          แต่ละหัวข้ออธิบายเป็นขั้นตอนพร้อมเลขข้อ (เช่น 8.1.3) มีภาพหน้าจอจริงของระบบ ปุ่มหรือช่องที่ต้องกดมี <b>กรอบสีแดง</b>{" "}
          ล้อมไว้ในภาพ และชื่อปุ่มหรือเมนูในเนื้อหาแสดงในกรอบสีฟ้า เช่น <span className="man-chip">บันทึก</span>
        </p>
        <Note
          n={{
            kind: "info",
            items: [
              "ภาพหน้าจอในคู่มือนี้ใช้ข้อมูลตัวอย่างจากระบบสาธิต ไม่ใช่ข้อมูลจริงของบริษัท",
              "ตัวเลขและรายชื่อบนหน้าจอจริงจะแตกต่างจากภาพ และเมนูที่เห็นขึ้นกับสิทธิ์ของแต่ละคน แต่ตำแหน่งปุ่มและขั้นตอนเหมือนกันทุกประการ",
              "ระหว่างใช้งานกดปุ่ม “วิธีใช้” บนแถบด้านบนของทุกหน้า เพื่อเปิดคำอธิบายของหน้านั้นได้ทันที",
            ],
          }}
        />
        <H3>ลำดับการทำงาน (ต้องทำอะไรก่อน-หลัง)</H3>
        <Table t={{ head: ["ช่วง", "งาน", "บทที่"], rows: WORKFLOW, widths: ["20%", "64%", "16%"] }} />
        <Note n={{ kind: "warn", items: ["ถ้าข้ามขั้น เช่น จ่ายวัสดุก่อนใส่ยอดยกมา ระบบจะไม่ยอมจ่ายเพราะยอดคงเหลือไม่พอ ควรใส่ยอดยกมาให้ครบก่อนเริ่มใช้งานจริง"] }} />
      </Chapter>

      {/* ---------- 1: general ---------- */}
      <Chapter id="general" num="1" title="ข้อมูลทั่วไปของระบบ">
        <p className="man-p">
          EquipManage เป็นโปรแกรมที่ใช้งานผ่านเว็บเบราว์เซอร์ (Google Chrome หรือ Microsoft Edge) ใช้เก็บข้อมูลอุปกรณ์ วัสดุสิ้นเปลือง
          การเบิกจ่าย งานซ่อม รถยนต์ การจัดซื้อ และค่าใช้จ่ายไว้ในที่เดียว ข้อมูลทั้งหมดอยู่ที่ <b>เครื่องหลัก</b> ของบริษัทเครื่องเดียว
          เครื่องอื่นในสำนักงานเปิดใช้งานผ่านลิงก์ของระบบ เช่น http://192.168.1.x:3002 ทุกคนจึงเห็นข้อมูลชุดเดียวกัน
        </p>
        <H3>1.1 การเข้าสู่ระบบ</H3>
        <Steps
          prefix="1.1"
          steps={[
            "เปิด Chrome หรือ Edge แล้วพิมพ์ลิงก์ของระบบ (ขอจากผู้ดูแลระบบ) ระบบจะแสดงหน้าเข้าสู่ระบบ",
            rich("กรอก ชื่อผู้ใช้ และ รหัสผ่าน ที่ได้รับจากผู้ดูแลระบบ แล้วคลิกปุ่ม “เข้าสู่ระบบ”"),
            "ถ้าเข้าครั้งแรก ระบบจะให้เปลี่ยนรหัสผ่านใหม่ก่อน (อย่างน้อย 8 ตัว มีทั้งตัวอักษรและตัวเลข)",
          ]}
        />
        {figure("login", "หน้าจอเข้าสู่ระบบ")}
        <Note n={{ kind: "tip", items: ["บันทึกลิงก์ของระบบเป็นบุ๊กมาร์ก (กด Ctrl+D) เพื่อเปิดครั้งต่อไปได้ทันที"] }} />
        <H3>1.2 ส่วนประกอบของหน้าจอ</H3>
        <p className="man-p">หลังเข้าสู่ระบบ ทุกหน้าประกอบด้วย 3 ส่วน</p>
        <ul className="man-ul">
          <li>
            <b>ด้านซ้าย (แถบเมนู)</b> แสดงเมนูทั้งหมดที่ผู้ใช้มีสิทธิ์ แบ่งเป็นกลุ่ม บนมือถือกดปุ่ม ☰ มุมซ้ายบนเพื่อเปิด
          </li>
          <li>
            <b>ด้านบน</b> ปุ่ม <span className="man-chip">ย้อนกลับ</span> ช่องค้นหา ปุ่ม <span className="man-chip">วิธีใช้</span> ปุ่มโหมดกลางคืน
            กระดิ่งแจ้งเตือน และเมนูผู้ใช้
          </li>
          <li>
            <b>ตรงกลาง</b> เนื้อหาของหน้า: หัวข้อ ปุ่มหลัก (สีส้ม มุมขวาบน) ตัวกรอง และตารางรายการ
          </li>
        </ul>
        <H3>1.3 เมนูของระบบ</H3>
        <p className="man-p">เมนูด้านซ้ายแบ่งเป็น 4 กลุ่ม: <b>งาน</b> (สิ่งที่รอคุณ) · <b>ทรัพย์สิน</b> (สิ่งของที่บริษัทมี) · <b>เอกสาร</b> (ใบที่ใช้เบิก ซื้อ ซ่อม ตรวจนับ) · <b>รายงานและระบบ</b> ผู้ใช้เห็นเฉพาะเมนูที่ตนเองมีสิทธิ์ใช้</p>
        <Table t={{ head: ["กลุ่มเมนู", "หน้าย่อย"], rows: MENU_TABLE, widths: ["28%", "72%"] }} />
        <H3>1.4 บทบาทและสิทธิ์ของผู้ใช้</H3>
        <p className="man-p">
          ผู้ใช้ทุกคนต้องมีบัญชีของตนเอง ผู้ดูแลระบบเป็นผู้สร้างบัญชีและกำหนดบทบาท บทบาทเป็นตัวกำหนดว่าเห็นเมนูใดและทำอะไรได้
          ระบบแยก <b>ผู้ขอ</b> กับ <b>ผู้อนุมัติ</b> เสมอ เพื่อให้มีการตรวจสอบซึ่งกันและกัน
        </p>
        <Table t={{ head: ["บทบาท", "ทำอะไรได้"], rows: ROLE_TABLE, widths: ["30%", "70%"] }} />
        <H3>1.5 การออกจากระบบ</H3>
        <Steps prefix="1.5" steps={["คลิกชื่อผู้ใช้ที่มุมขวาบน", rich("คลิก “ออกจากระบบ” (ควรออกจากระบบทุกครั้งเมื่อใช้เครื่องร่วมกับผู้อื่น)")]} />
      </Chapter>

      {/* ---------- guide chapters ---------- */}
      {sections.map((s, i) => guideChapter(s, FIRST + i))}

      {/* ---------- troubleshooting ---------- */}
      {faq && (
        <Chapter id="faq" num={String(FIRST + sections.length)} title={CHAPTER_TITLE.faq}>
          <p className="man-p">
            เมื่อระบบมีปัญหา ให้ทำ 3 ข้อนี้ก่อน: (1) กด F5 เพื่อรีเฟรชหน้า (ข้อมูลไม่หาย) (2) ตรวจว่าเครื่องหลักเปิดอยู่และเข้าสู่ Windows แล้ว
            (3) ตรวจว่าเครื่องที่ใช้งานต่อ Wi-Fi/LAN ของบริษัท ถ้ายังไม่หาย ให้ดูตารางด้านล่าง หรือถ่ายภาพหน้าจอ (Windows + Shift + S) ส่งผู้ดูแลระบบ
          </p>
          <Table
            t={{
              head: ["ถ้าเจอแบบนี้", "ให้ทำแบบนี้"],
              rows: faq.topics.flatMap((t) => t.steps).map((s) => {
                const at = s.indexOf(" → ");
                return at < 0 ? [s, ""] : [s.slice(0, at), s.slice(at + 3)];
              }),
              widths: ["38%", "62%"],
            }}
          />
          <H3>{FIRST + sections.length}.1 ข้อมูลหาย หรือเครื่องหลักเสีย</H3>
          <Steps
            prefix={`${FIRST + sections.length}.1`}
            steps={[
              "แจ้งทุกคนให้หยุดบันทึกข้อมูลในระบบทันที",
              "ตรวจว่าเปิดลิงก์ถูกต้อง (ส่วนใหญ่ “ข้อมูลหาย” เกิดจากเปิดผิดเครื่องหรือผิดลิงก์)",
              "ถ้าเครื่องหลักเสีย ให้ติดตั้งระบบบนเครื่องใหม่จากไฟล์ติดตั้ง แล้วกู้คืนจากไฟล์สำรองล่าสุด (บทที่ 22)",
              "ติดต่อผู้ดูแลระบบหรือฝ่าย IT ตามแบบบันทึกส่งมอบงาน (ภาคผนวก ข)",
            ]}
          />
        </Chapter>
      )}

      {/* ---------- appendices ---------- */}
      <Chapter id="app-a" num="ก" title="ภาคผนวก ก ช่องที่ต้องกรอกในแต่ละแบบฟอร์ม">
        <p className="man-p">
          ช่องในคอลัมน์ “ต้องกรอก” ถ้าเว้นว่าง ระบบจะไม่ยอมบันทึกและแสดงข้อความสีแดงใต้ช่องนั้น ส่วนช่องในคอลัมน์ “ไม่บังคับ” เว้นว่างได้
        </p>
        <Table t={{ head: ["แบบฟอร์ม", "ต้องกรอก", "ไม่บังคับ"], rows: REQUIRED_FIELDS, widths: ["22%", "42%", "36%"] }} />
      </Chapter>
      <Chapter id="app-b" num="ข" title="ภาคผนวก ข แบบบันทึกส่งมอบงาน">
        <p className="man-p">กรอกด้วยปากกา และเก็บในซองปิดผนึกหรือตู้ที่ล็อกได้ ห้ามเก็บรหัสผ่านไว้ในคอมพิวเตอร์</p>
        <Table t={{ head: ["รายการ", "ข้อมูล"], rows: HANDOVER, widths: ["38%", "62%"] }} />
      </Chapter>
      <ReaderBar />
    </article>
  );
}
