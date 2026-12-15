"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const axis = { fontSize: 11, fill: "#8b92a5" };
const tooltipStyle = {
  background: "#171b24",
  border: "1px solid #242a36",
  borderRadius: 8,
  fontSize: 12,
  color: "#eef0f6",
};

export function ConversationsChart({
  data,
}: {
  data: { dia: string; recebidas: number; respondidas: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <defs>
          <linearGradient id="gRec" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7c6cf7" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#7c6cf7" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="gResp" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2dd4bf" stopOpacity={0.3} />
            <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#242a36" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="dia" tick={axis} axisLine={false} tickLine={false} />
        <YAxis tick={axis} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: "#242a36" }} />
        <Area type="monotone" dataKey="recebidas" name="Recebidas" stroke="#7c6cf7" strokeWidth={2} fill="url(#gRec)" />
        <Area type="monotone" dataKey="respondidas" name="Respondidas" stroke="#2dd4bf" strokeWidth={2} fill="url(#gResp)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function AutomationsChart({ data }: { data: { nome: string; execucoes: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} layout="vertical" margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
        <CartesianGrid stroke="#242a36" strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={axis} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="nome" tick={axis} axisLine={false} tickLine={false} width={130} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "#171b24" }} />
        <Bar dataKey="execucoes" name="Execuções" fill="#7c6cf7" radius={[0, 6, 6, 0]} barSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}
