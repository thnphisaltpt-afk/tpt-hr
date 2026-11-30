const { PrismaClient } = require("@prisma/client");

async function main() {
  const prisma = new PrismaClient();
  try {
    const admin = await prisma.userRole.findFirst({ where: { role: { code: "ADMIN" } } });
    console.log(admin ? "yes" : "no");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
