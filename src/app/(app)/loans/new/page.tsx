import { redirect } from "next/navigation";

/** Borrowing equipment is part of the requisition (one document for the job's materials and equipment). */
export default function NewLoanPage() {
  redirect("/requisitions/new");
}
