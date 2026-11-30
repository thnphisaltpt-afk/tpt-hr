-- Requisition templates (ชุดเบิกประจำ): a named set of materials and quantities added to a requisition in one click.
CREATE TABLE IF NOT EXISTS "requisition_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "requisition_templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "requisition_templates_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "requisition_templates_owner_id_idx" ON "requisition_templates"("owner_id");

CREATE TABLE IF NOT EXISTS "requisition_template_items" (
    "id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "material_id" TEXT NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "requisition_template_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "requisition_template_items_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "requisition_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "requisition_template_items_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "requisition_template_items_qty_check" CHECK ("qty" > 0)
);
CREATE INDEX IF NOT EXISTS "requisition_template_items_template_id_idx" ON "requisition_template_items"("template_id");
