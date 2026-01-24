"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { MemberStatus } from "@prisma/client";

export async function addMember(formData: FormData) {
  const name = formData.get("name")?.toString();
  const houseName = formData.get("houseName")?.toString();
  const phone = formData.get("phone")?.toString();
  const monthlyAmount = Number(formData.get("monthlyAmount"));
  const isActive = formData.get("isActive") === "on";

  if (!name || !monthlyAmount) {
    throw new Error("Name and monthly amount are required");
  }

  await prisma.member.create({
    data: {
      name,
      houseName,
      phone,
      monthlyAmount,
      status: isActive ? MemberStatus.ACTIVE : MemberStatus.INACTIVE,
    },
  });

  revalidatePath("/members");
  redirect("/members");
}

export async function updateMember(id: number, formData: FormData) {
  const name = formData.get("name")?.toString();
  const houseName = formData.get("houseName")?.toString();
  const phone = formData.get("phone")?.toString();
  const monthlyAmount = Number(formData.get("monthlyAmount"));
  const statusIdx = formData.get("status")?.toString();

  if (!name || !monthlyAmount) {
    throw new Error("Name and monthly amount are required");
  }

  await prisma.member.update({
    where: { id },
    data: {
      name,
      houseName,
      phone,
      monthlyAmount,
      status: statusIdx as MemberStatus,
    },
  });

  revalidatePath("/members");
}

export async function deleteMember(id: number) {
  try {
    await prisma.member.delete({
      where: { id }
    });
    revalidatePath("/members");
    revalidatePath("/"); // Update dashboard too
    return { success: true };
  } catch (error) {
    console.error("Delete member error:", error);
    return { success: false, error: "Failed to delete member" };
  }
}

export async function getMembers(query?: string) {
  if (query) {
    return await prisma.member.findMany({
      where: {
        OR: [
          { name: { contains: query, mode: 'insensitive' } },
          { houseName: { contains: query, mode: 'insensitive' } },
          { phone: { contains: query, mode: 'insensitive' } },
        ]
      },
      orderBy: { name: 'asc' }
    });
  }
  return await prisma.member.findMany({
    orderBy: { name: 'asc' }
  });
}
