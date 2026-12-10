import { useState, useMemo } from "react";
import { useApiList } from "../lib/contentApi";
import { motion, AnimatePresence } from "framer-motion";
import { SearchX, Users, Sparkles } from "lucide-react";
import {
  teamMembers,
  teamDepartments,
  type TeamDepartment,
  type TeammateProfile,
} from "../data/team";
import { TeammateCard } from "../components/team/TeammateCard";
import { TeammateModal } from "../components/team/TeammateModal";
import { DepartmentFilter } from "../components/team/DepartmentFilter";
import { SearchBar } from "../components/ui/SearchBar";
import { SEOHead } from "../components/SEOHead";
import { Link } from "react-router-dom";
import SceneHero from "../components/layout/SceneHero";
import { generatedVisuals } from "../data/generatedVisuals";

export default function TeamPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeDepartment, setActiveDepartment] = useState<TeamDepartment>("All");
  const [selectedMember, setSelectedMember] = useState<TeammateProfile | null>(null);
  const roster = useApiList<TeammateProfile>("/api/team", teamMembers);

  const filteredMembers = useMemo(() => {
    return roster.filter((member) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        member.name.toLowerCase().includes(q) ||
        member.role.toLowerCase().includes(q) ||
        member.tagline.toLowerCase().includes(q) ||
        member.skills.some((s) => s.toLowerCase().includes(q)) ||
        member.location.toLowerCase().includes(q);

      const matchesDept =
        activeDepartment === "All" || member.department === activeDepartment;

      return matchesSearch && matchesDept;
    });
  }, [searchQuery, activeDepartment, roster]);

  const departmentCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: roster.length,
    };
    for (const m of roster) {
      counts[m.department] = (counts[m.department] || 0) + 1;
    }
    return counts;
  }, [roster]);

  return (
    <>
      <SEOHead
        title="Collective & Core Teammates"
        description="Meet Lorapok Labs engineers, technical advisors, business operations leaders, visual directors, and autonomous AI researchers — including founder Mohammad Maizied Hasan Majumder, Principal Technical Advisor Ishtiak Shovon, Executive Director of Business Operations Taif Ul Islam, and Visual Media Director Ashraf Uddin Ahmed (Joy)."
        path="/team/"
        keywords="Lorapok team, Ishtiak Shovon, technical advisor, systems architect, Taif Ul Islam, business operations, client onboarding, DebugVision, Ashraf Uddin Ahmed, Shamim Ahammed, Borshon Mondol, Lorapok Labs collective"
      />

      <div className="v4-inner-page min-h-screen py-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full">
        <SceneHero
          image={generatedVisuals.collectiveStudio.path}
          alt={generatedVisuals.collectiveStudio.alt}
          tone="gold"
          eyebrow={<><Users size={14} /> LORAPOK COLLECTIVE</>}
          title={<>The minds behind <em>Lorapok Labs.</em></>}
          description="A distributed collective of engineers, technical advisors, agent architects, visual directors, and strategists building open technology with craft and soul."
        >
          <div className="scene-hero__actions">
            <Link to="/contact/">Join the collective</Link>
            <a href="https://github.com/Lorapok" target="_blank" rel="noopener noreferrer">Explore our work ↗</a>
          </div>
        </SceneHero>

        {/* Search & Department Filters */}
        <div className="flex flex-col gap-6 max-w-4xl mx-auto mb-10">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search team by name, role, tech stack, or location..."
          />
          <DepartmentFilter
            departments={teamDepartments}
            activeDepartment={activeDepartment}
            onChange={setActiveDepartment}
            counts={departmentCounts}
          />
        </div>

        {/* Result Counter */}
        <div className="max-w-7xl mx-auto flex items-center justify-between text-xs font-mono text-gray-500 mb-6 px-1">
          <span>
            SHOWING {filteredMembers.length} OF {roster.length} COLLECTIVE MEMBERS
          </span>
          {activeDepartment !== "All" && (
            <button
              onClick={() => setActiveDepartment("All")}
              className="text-[#67ff8f] hover:underline"
            >
              Reset Filter
            </button>
          )}
        </div>

        {/* Members Grid */}
        {filteredMembers.length > 0 ? (
          <motion.div
            layout
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-20"
          >
            <AnimatePresence>
              {filteredMembers.map((member) => (
                <TeammateCard
                  key={member.id}
                  member={member}
                  onSelect={(m) => setSelectedMember(m)}
                />
              ))}
            </AnimatePresence>
          </motion.div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center bg-white/[0.01] border border-white/5 rounded-2xl mb-20">
            <div className="p-4 rounded-full bg-white/5 text-gray-400 mb-4">
              <SearchX size={32} />
            </div>
            <h3 className="text-lg font-bold text-white mb-1">No teammates match your search</h3>
            <p className="text-sm text-gray-400 max-w-md mb-6">
              Try adjusting your query or resetting the department filter to view all members.
            </p>
            <button
              onClick={() => {
                setSearchQuery("");
                setActiveDepartment("All");
              }}
              className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono text-white transition-colors"
            >
              Reset Search & Filters
            </button>
          </div>
        )}

        {/* Join the Collective Banner */}
        <div className="relative rounded-3xl overflow-hidden border border-white/10 bg-gradient-to-r from-white/[0.02] via-[#67ff8f]/[0.04] to-white/[0.02] p-8 sm:p-12 text-center max-w-4xl mx-auto shadow-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-gray-300 text-xs font-mono mb-4">
            <Sparkles size={14} className="text-[#67ff8f]" /> Open Engineering
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-3">
            Build With Us at Lorapok Labs
          </h2>
          <p className="text-gray-400 text-sm max-w-xl mx-auto mb-8 leading-relaxed">
            We welcome open-source developers, interface artisans, and AI researchers who care deeply about craft, low latency, and sensory computing.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link
              to="/contact/"
              className="px-6 py-3 rounded-xl bg-[#67ff8f] text-black font-semibold text-sm hover:bg-[#8affab] transition-all shadow-[0_0_25px_rgba(103,255,143,0.3)]"
            >
              Get in Touch & Join
            </Link>
            <a
              href="https://github.com/Lorapok"
              target="_blank"
              rel="noopener noreferrer"
              className="px-6 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-white font-semibold text-sm border border-white/10 transition-colors"
            >
              Explore GitHub Org
            </a>
          </div>
        </div>

        {/* Profile / CV Modal */}
        <TeammateModal
          member={selectedMember}
          onClose={() => setSelectedMember(null)}
        />
      </div>
    </>
  );
}
