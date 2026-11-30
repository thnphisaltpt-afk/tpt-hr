// Prints the state the launcher needs: "<employees> <hasAdmin>", e.g. "0 no".
const { PrismaClient } = require("@prisma/client");
(async () => {
  const prisma = new PrismaClient();
  try {
    const [n, admin] = await Promise.all([prisma.employee.count(), prisma.userRole.findFirst({ where: { role: { code: "ADMIN" } } })]);
    console.log(`${n} ${admin ? "yes" : "no"}`);
  } finally {
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
