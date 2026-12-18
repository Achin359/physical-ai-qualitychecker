'use client';
import { use } from 'react';
import { ReportProvider } from '@/components/report';

export default function SubLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <div className="wrap"><ReportProvider slug={slug}>{children}</ReportProvider></div>;
}
