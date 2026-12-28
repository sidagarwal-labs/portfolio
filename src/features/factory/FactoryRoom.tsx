import { useId } from "react";

function Skyline({ night }: { night: boolean }) {
  return (
    <g transform="translate(51 6)">
      <path fill="#201f35" d="M-4-3h106v32H-4z" />
      <path fill={night ? "#384478" : "#756fa8"} d="M0 0h98v26H0z" />
      <path fill={night ? "#465e94" : "#b47fa7"} d="M0 6h98v20H0z" />
      <path fill={night ? "#5c88b2" : "#ec9598"} d="M0 11h98v15H0z" />
      <path fill={night ? "#84b8c7" : "#ffc394"} d="M0 15h98v11H0z" />
      {night ? <>
        <path fill="#e8fced" d="M15 2h3v1h-2v4h2v1h3V7h1v2h-2v1h-5V9h-1V8h-1V4h1V3h1z" />
        <path fill="#bde9ff" d="M4 6h1v1H4zM31 2h1v1h-1zM41 7h1v1h-1zM63 3h1v1h-1zM79 7h1v1h-1zM92 3h1v1h-1zM56 9h3v1h-3zm1-1h1v3h-1z" />
      </> : <>
        <path fill="#ffe8ac" d="M64 8h6v1h2v2h1v6H61v-6h1V9h2z" />
        <path fill="#ffbfaf" d="M0 8h8V7h9V6h7v2h5v1H0zM32 11h8v-1h12v2H32zM78 5h6V4h8v2h6v1H78z" />
      </>}
      <path fill={night ? "#485e87" : "#a16e8c"} d="M0 13h5v4h5v-5h4v2h3v4h8v-4h7v1h2v3h9v-5h6v3h4v-5h3v6h9v2h5v-5h8v3h5v-4h8v4h7v9H0z" />
      <path fill="#494469" d="M0 17h6v-2h4v6h9v-5h4v4h4v-2h7v3h3v-7h2v-2h2V8h1v6h3v8h10v-6h6v5h6v-2h6v3h6v-9h3V9h1v4h3v6h5v-3h7v10H0z" />
      <path fill="#2b2d4b" d="M0 22h7v-3h5v-4h4v-1h1v6h2v4h10v-3h6v2h9v-4h5v3h6v2h8v-4h4v-3h3v5h7v-2h3v4h8v-4h4v2h6v4H0z" />
      <path fill="#ffd69a" d="M2 19h1v1H2zM13 17h2v1h-2zM13 20h2v1h-2zM22 21h1v1h-1zM30 23h2v1h-2zM39 16h1v1h-1zM42 16h1v1h-1zM42 19h1v1h-1zM57 18h2v1h-2zM64 22h1v1h-1zM81 15h1v1h-1zM84 17h1v1h-1zM93 19h2v1h-2z" />
      <path fill="#28283e" d="M23 0h2v26h-2zM48 0h2v26h-2zM73 0h2v26h-2z" />
      <path fill="#d1c2d8" opacity=".35" d="M0 0h98v1H0zM0 1h1v25H0zM25 1h1v25h-1zM50 1h1v25h-1zM75 1h1v25h-1z" />
      <path fill="#352c43" d="M-6 27h110v4H-6z" />
      <path fill="#c28e82" d="M-6 27h110v1H-6z" />
      <path fill="#856072" d="M-5 28h108v1H-5z" />
    </g>
  );
}

function WallDecor({ night }: { night: boolean }) {
  return (
    <g transform={night ? "translate(200 0) scale(-1 1)" : undefined}>
      <path fill="#272337" d="M8 31h35v4H8zM12 35h3v3h-3zM35 35h3v3h-3zM10 21h15v10H10z" />
      <path fill="#d59978" d="M8 31h35v1H8zM11 21h3v9h-3z" />
      <path fill="#8bc6bc" d="M15 23h4v7h-4z" />
      <path fill="#cf6d64" d="M20 19h4v11h-4z" />
      <path fill="#ffdaa0" d="M11 23h3v1h-3zM15 28h4v1h-4zM20 21h4v1h-4z" />
      <path fill="#232438" d="M27 24h12v4h-1v3H28v-3h-1z" />
      <path fill="#d3886a" d="M28 25h10v2h-1v3h-8v-3h-1z" />
      <path fill="#ffbf88" d="M28 25h10v1H28z" />
      <path fill="#254643" d="M31 24v-4h-4v-2h-2v-5h4v2h2v-5h2V8h3v9h3v-2h4v5h-2v2h-5v3z" />
      <path fill="#448675" d="M32 23v-6h-2v-2h-4v2h2v2h3v2h-4v2h3v1h5v-3h5v-2h2v-3h-2v2h-4v1h-2v-4h1v-5h-2v3h-1z" />
      <path fill="#8ad8a3" d="M33 10h2v3h-2zM26 14h3v2h-3zM37 18h3v2h-3zM29 21h3v1h-3z" />
      <path fill="#232135" d="M158 10h34v22h-34z" />
      <path fill="#9e7070" d="M159 11h32v19h-32z" />
      <path fill="#282d45" d="M161 13h28v15h-28z" />
      {night ? <path fill="#85e2d2" d="M165 17h5v5h-5zM180 15h5v5h-5zM180 22h5v5h-5zM170 19h4v-2h6v1h-5v6h5v1h-6v-5h-4z" />
        : <path fill="#ffce88" d="M170 16h2v2h-2v2h-2v1h2v2h2v2h-2v-2h-2v-2h-2v-1h2v-2h2zM180 16h-2v2h2v2h2v1h-2v2h-2v2h2v-2h2v-2h2v-1h-2v-2h-2zM174 19h2v6h-2zm1-3h2v3h-2z" />}
      <path fill="#ffe7ac" d="M185 25h6v7h-6zM178 31h5v5h-5z" />
      <path fill="#da916d" d="M187 25h2v1h-2zM186 28h4v1h-4z" />
    </g>
  );
}

function Operator({ night, right }: { night: boolean; right: boolean }) {
  const glasses = night === right;
  const hair = glasses ? (night ? "#be6744" : "#773f39") : "#342c46";
  const shirt = right ? (night ? "#e39449" : "#42b2a1") : night ? "#a38de0" : "#e4745f";
  return (
    <g className="factory-worker">
      <path fill="#201c2a" d="M53 70v-7h2v-3h4v-3h14v3h4v3h2v7z" />
      <path fill={shirt} d="M55 69v-5h2v-2h5v-2h8v2h5v2h2v5z" />
      <path fill="#fff1cb" d="M61 61h10v2h-2v2h-2v2h-2v-2h-2v-2h-2z" />
      <path fill="#211d30" d="M53 54v-9h2v-5h3v-2h4v-2h9v2h4v2h2v4h2v11h-3v3h-4v3H60v-2h-3v-5z" />
      <path fill="currentColor" d="M56 46h17v4h3v4h-3v3h-2v2H60v-2h-2v-4h-2z" />
      <path fill="#913f45" opacity=".4" d="M58 53h3v2h-3zM69 53h3v2h-3zM61 58h10v1H61z" />
      <path className="factory-worker__eyes" fill="#2a2234" d="M60 50h2v3h-2zM68 50h2v3h-2z" />
      <path fill="#2a2234" d="M64 55h3v1h-3z" />
      <path fill={hair} d="M55 48v-4h2v-3h3v-2h4v-1h6v2h4v2h2v3h1v4h-4v-2h-3v-2h-2v2h-6v-2h-2v2h-2v1z" />
      {glasses ? <>
        <path fill="#412736" d="M54 45h2v-3h1v-2h3v-3h9v1h5v2h2v3h-3v-1h-9v1h-6v2z" />
        <path fill={hair} d="M55 43h3v-3h3v-2h7v1h5v2h-8v1h-5v2h-5z" />
        <path fill="#f5a66c" d="M59 40h3v1h-3zM64 39h4v1h-4z" />
        <path fill="none" stroke="#352b40" d="M57.5 49.5h6v5h-6zM66.5 49.5h6v5h-6zM64 50.5h2" />
        <path fill="#fff5d2" d="M58 50h2v1h-2zM67 50h1v1h-1z" />
      </> : <>
        <path fill="#211e32" d="M65 38v-4h2v-2h7v1h2v2h2v4h-2v3h-8v-4zM54 48v-6h2v-2h3v-2h4v5h-4v3h-2v2z" />
        <path fill="#554665" d="M68 34h5v1h2v2h-3v-1h-4zM58 42h4v-2h5v2h-4v1h-5z" />
        <path fill={shirt} d="M70 39h5v2h-5zM73 55h2v2h-2z" />
      </>}
      {!right && <>
        <path fill="#252335" d="M52 47h5v8h-5zM74 46h6v9h-6zM76 45h2v-4h-2v-2h-3v-2H62v-2h12v2h3v2h2v7h-3z" />
        <path fill="#a8bdd2" d="M53 48h2v5h-2zM76 48h3v5h-3zM74 38h2v1h-2z" />
        <path fill={shirt} d="M77 49h2v3h-2z" />
      </>}
    </g>
  );
}

function Desk({ night, right }: { night: boolean; right: boolean }) {
  const skin = night === right ? "#ffc597" : "#c67c59";
  return (
    <g className="factory-desk" color={skin} data-side={right ? "right" : "left"} transform={right ? "translate(200 0) scale(-1 1)" : undefined}>
      <path fill="#211c33" d="M10 85h80v3H10zM13 76h74v11H13z" />
      <path fill="#985757" d="M15 78h18v7H15zM82 78h3v7h-3z" />
      <path fill="#57364b" d="M15 81h18v1H15zM35 78h44v2H35z" />
      <path fill="#dda171" d="M21 79h5v1h-5zM21 83h5v1h-5z" />
      <path fill="#211c33" d="M9 68h82v9H9z" />
      <path fill="#d88a63" d="M10 69h80v6H10z" />
      <path fill="#f5ba7e" d="M10 69h80v4H10z" />
      <path fill="#ffda98" d="M11 72h32v1H11zM46 72h15v1H46zM75 72h13v1H75z" />
      <path fill="#a25751" d="M12 75h77v1H12zM14 70h26v1H14z" />
      <path fill="#1c2032" d="M17 43h32v20H36v4h4v2H25v-2h5v-4H17z" />
      <path fill="#565477" d="M18 44h30v17H18zM31 63h4v4h-4z" />
      <path fill="#1a293d" d="M19 45h28v15H19z" />
      <path fill="#3c4f6a" d="M19 45h28v2H19zM21 48h1v11h-1z" />
      <path fill="#ffb663" d="M20 45h1v1h-1zM22 45h1v1h-1z" />
      {right === night ? <>
        <path fill="#79d6d8" d="M23 49h10v1H23zM26 51h5v1h-5zM29 53h7v1h-7zM26 55h10v1H26zM23 57h5v1h-5z" />
        <path fill="#ffbc82" d="M35 49h6v1h-6zM33 51h5v1h-5zM38 55h5v1h-5z" />
        <path fill="#c0a7fc" d="M38 53h7v1h-7zM30 57h6v1h-6z" />
      </> : <>
        <path fill="#6787b6" d="M24 49h9v6h-9zM24 56h9v1h-9z" />
        <path fill="#a8edcf" d="M35 49h8v1h-8zM35 52h5v1h-5zM35 54h8v1h-8zM24 58h15v1H24z" />
        <path fill="#ffce87" d="M26 51h2v2h-2zM41 52h3v1h-3z" />
      </>}
      <path fill="#90dec6" d="M44 61h2v1h-2z" />
      <path fill="#1d1c2e" d="M51 69V56h3v-3h24v3h2v13z" />
      <path fill="#45405d" d="M53 67V56h25v11z" />
      <Operator night={night} right={right} />
      <path fill="#46344b" d="M48 68h25v4H48z" />
      <path fill="#d7c8c0" d="M49 69h23v2H49z" />
      <g className="factory-worker__typing">
        <path fill="#29273d" d="M53 66h4v-1h5v2h2v3H53z" />
        <path fill="currentColor" d="M56 67h6v2h-6z" />
      </g>
      <g className="factory-worker__reach">
        <path fill="#29273d" d="M68 66h5v-1h3v5h-9v-3h1z" />
        <path fill="currentColor" d="M69 67h5v2h-5z" />
      </g>
      <g className="factory-worker__cup">
        <path fill="#46344b" d="M78 63h8v2h2v4h-2v2h-8z" />
        <path fill="#d7c8c0" d="M79 64h6v1h2v3h-2v2h-6z" />
        <path fill="#fff4cc" d="M79 64h6v1h-6zM79 65h3v4h-3z" />
        <path fill="#795252" d="M80 65h4v1h-4zM86 66h1v2h-1z" />
      </g>
      <path fill="#242135" d="M11 59h5v4h4v6h-9z" />
      <path fill="#74ad8f" d="M12 60h3v5h-3zM16 63h2v2h-2z" />
      <path fill="#f6c585" d="M12 65h7v1h-7z" />
    </g>
  );
}

export function BenchmarkStation() {
  return (
    <svg className="factory-workshop__scene" viewBox="0 0 200 94" shapeRendering="crispEdges" aria-hidden="true">
      <path fill="#303952" d="M0 0h200v94H0z" />
      <path fill="#4b5979" d="M4 4h192v66H4z" />
      <Skyline night />
      <path fill="#171e36" d="M4 68h192v8H4zM12 76h9v15h-9zM179 76h9v15h-9zM0 90h200v4H0z" />
      <path fill="#d69c76" d="M5 69h190v4H5z" />
      <path fill="#ffdaa0" d="M5 69h190v1H5z" />
      {[13, 111].map((x, index) => <g key={x} transform={`translate(${x} 26)`}>
        <path fill="#171e36" d="M0 0h76v36H0zM32 36h12v5H32zM24 41h28v2H24zM14 44h48v3H14z" />
        <path fill="#8794ba" d="M1 1h74v1H1zM33 36h10v4H33zM15 44h46v2H15z" />
        <path fill="#253551" d="M4 4h68v27H4z" />
        <path fill="#87dadc" d="M4 4h68v4H4zM7 11h11v3H7zM7 18h7v3H7zM7 25h13v3H7zM69 33h3v1h-3z" />
        <path stroke="#537297" d="M23 8v23M39 8v23M55 8v23M4 16h68M4 23h68" />
        <path fill="#b5c6ef" d="M27 11h9v3h-9zM43 11h7v3h-7zM59 11h9v3h-9zM27 18h6v3h-6zM59 18h5v3h-5zM27 25h9v3h-9zM43 25h9v3h-9zM59 25h8v3h-8z" />
        <rect x="41" y="17" width="13" height="5" fill={index ? "#ff957b" : "#92efbd"} />
      </g>)}
      <path fill="#ffda94" d="M96 43h8v2h-8zM96 48h8v2h-8zM101 40h2v3h-2zM99 45h2v3h-2zM97 50h2v3h-2z" />
    </svg>
  );
}

export function ResearchStation() {
  return (
    <svg className="factory-workshop__scene" viewBox="0 0 200 94" shapeRendering="crispEdges" aria-hidden="true">
      <path fill="#272d47" d="M0 0h200v94H0z" />
      <path fill="#394160" d="M3 4h194v76H3z" />
      <path stroke="#465176" d="M5 14h190M5 47h190M13 5v57M71 5v57M129 5v57M187 5v57" />
      <path fill="#131933" d="M26 0h2v7h-2zM114 0h2v7h-2zM21 6h100v5H21zM7 67h186v7H7zM15 74h9v17h-9zM176 74h9v17h-9z" />
      <path fill="#f4d4a0" d="M24 8h94v2H24zM7 66h186v2H7z" />
      <path fill="#7573a0" d="M7 68h186v3H7zM15 75h5v16h-5zM176 75h5v16h-5zM59 55h20v8H59zM49 62h40v3H49z" />
      <path fill="#171e36" d="M14 16h110v43H14zM50 63h39v2H50zM38 69h63v3H38zM0 90h200v4H0z" />
      <path fill="#242f46" d="M18 20h102v34H18z" />
      <path fill="#b0aaca" d="M14 16h110v1H14zM37 66h65v3H37zM108 66h7v3h-7zM60 56h17v1H60z" />
      <g className="factory-research__network">
        <path fill="none" stroke="currentColor" d="m27 31 20-6 22 24 22-24 20 12-20 12-22-24-22 24-20-18 20 6h44l20 0M27 44l20-19 22 12 22 12M27 44l20 5 22-12 22-12" />
        {[27, 47, 69, 91, 111].map((x, column) => (
          <g key={x} fill={column % 2 ? "#edacff" : "currentColor"} stroke="#222a44">
            {(column === 0 ? [31, 44] : column === 4 ? [37] : [25, 37, 49]).map((y) => (
              <rect key={y} x={x - 3} y={y - 3} width="6" height="6" />
            ))}
          </g>
        ))}
      </g>
      <g className="factory-research__gpu">
        <path fill="#151a31" d="M132 11h54v55h-54z" />
        <path fill="#747aa6" d="M134 12h50v2h-50zM134 15h2v47h-2zM137 17h39v21h-39zM137 41h39v19h-39z" />
        <path fill="#353c5c" d="M138 18h37v19h-37zM138 42h37v17h-37zM178 21h5v39h-5z" />
        {[147, 165].map((x) => <g key={x} transform={`translate(${x} 50)`}>
          <path fill="#171c31" d="M-7-4h3v-3h8v3h3v8H4v3h-8V4h-3z" />
          <path fill="currentColor" d="M-2-5h4v4h3v3H1v3h-3V1h-3v-3h3z" />
          <path fill="#29304a" d="M-1-1h2v2h-2z" />
        </g>)}
        <path fill="currentColor" d="M142 22h13v11h-13zM160 22h3v10h-3zM166 22h3v10h-3zM179 16h3v3h-3zM140 61h33v1h-33z" />
        <path fill="#262941" d="M144 24h9v7h-9z" />
      </g>
      <path fill="none" stroke="#1e2237" strokeWidth="2" d="M81 77v5h63v-5M19 85h162" />
    </svg>
  );
}

export default function FactoryRoom({ night }: { night: boolean }) {
  const wall = useId();
  return (
    <svg className="factory-workshop__scene" viewBox="0 0 200 94" shapeRendering="crispEdges" aria-hidden="true">
      <defs>
        <pattern id={wall} width="28" height="16" patternUnits="userSpaceOnUse">
          <rect width="28" height="16" fill={night ? "#46516b" : "#655970"} />
          <path fill="#17182b" opacity=".25" d="M0 0h28v1H0zM0 8h28v1H0zM2 1h1v7H2zM16 9h1v7h-1z" />
          <path fill="#fff" opacity=".08" d="M3 1h23v1H3zM0 9h14v1H0zM17 9h11v1H17z" />
        </pattern>
      </defs>
      <rect width="200" height="94" fill={`url(#${wall})`} />
      <path fill="#272639" d="M0 0h200v3H0zM0 3h4v89H0zM196 3h4v89h-4zM4 65h192v3H4z" />
      <path fill="#898199" d="M1 4h1v59H1zM198 4h1v59h-1zM4 4h192v1H4z" />
      <path fill="#382e46" d="M0 68h200v26H0z" />
      <path fill="#51475e" d="M4 69h192v4H4zM4 74h192v5H4zM4 80h192v5H4zM4 86h192v4H4z" />
      <path fill="#ffe8af" d="M12 3h24v1H12zM164 3h24v1h-24z" />
      <Skyline night={night} />
      <WallDecor night={night} />
      <Desk night={night} right={false} />
      <Desk night={night} right />
      <path fill="#282039" d="M92 84h16v2H92z" />
      <g className="factory-workshop__bot">
        <path fill="#211d32" d="M99 65h2v6h5v2h2v8h-2v3h-4v-2h-4v2h-4v-3h-2v-8h2v-2h5z" />
        <path fill="#ffc674" d="M98 65h4v3h-4z" />
        <path fill="#c4bfd6" d="M95 72h10v2h2v6h-2v1H95v-1h-2v-6h2z" />
        <path fill="#302f49" d="M95 74h10v5H95z" />
        <path fill="#80e7d9" d="M97 75h1v3h-1zM102 75h1v3h-1z" />
      </g>
      <path fill="#252338" d="M0 91h200v3H0z" />
      <path className="factory-workshop__belt" d="M0 92h200" strokeDasharray="5 4" />
    </svg>
  );
}
