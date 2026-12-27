import { useState } from "react";
import { Users } from "lucide-react";
import { Dialog } from "./Replan";

/** Student numbers stay out of the repo: web/.env.local holds them in the order
 * of the list, separated by commas, and only the built page has them. */
const NUMBERS = String(import.meta.env.VITE_TEAM_IDS ?? "").split(",");
const TEAM = [
  ["Bùi Nguyễn Nguyên Khang", "Nhóm trưởng"],
  ["Lê Minh Hoàng", "Thành viên"],
  ["Huỳnh Trung Nghĩa", "Thành viên"],
  ["Nguyễn Thị Kiều Trang", "Thành viên"],
] as const;

/** The people behind the software, opened from the end of the sidebar. */
export function Team() {
  const [show, setShow] = useState(false);
  return (
    <>
      <button
        className="switch-theme"
        aria-haspopup="dialog"
        aria-label="Đội ShipCODE"
        title="Đội ShipCODE"
        onClick={() => setShow(true)}
      >
        <Users />
        <span>Đội ShipCODE</span>
      </button>
      {show && (
        <Dialog title="Đội ShipCODE" close={() => setShow(false)}>
          <p className="note">Vòng Chung kết IT Hackathon 2026</p>
          <ul className="team">
            {TEAM.map(([name, role], i) => (
              <li key={name}>
                <div>
                  <b>{name}</b>
                  <small>{role}</small>
                </div>
                {NUMBERS[i]?.trim() && (
                  <div>
                    <b>{NUMBERS[i].trim()}</b>
                    <small>MSSV</small>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </>
  );
}
