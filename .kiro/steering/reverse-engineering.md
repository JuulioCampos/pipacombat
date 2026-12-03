---
inclusion: manual
name: reverse-engineering-tools
description: Skill de engenharia reversa para análise de binários, proteções de jogos, drivers, dumps e traces. Cobre ferramentas, workflows, anti-debug, obfuscação e proteções como VMProtect/Themida/OLLVM.
---

# Reverse Engineering Tools Skill

Baseado em: [awesome-game-security](https://github.com/gmh5225/awesome-game-security) — skill `reverse-engineering-tools`.

Ao analisar qualquer artefato, registre: hash do sample, formato, arquitetura, versão da ferramenta, ambiente e endereços observados. Separe inferência estática de evidência em runtime. Saída do decompilador é reconstrução — valide contra instruções e constraints de ABI.

---

## Roteamento por tipo de pergunta

| Pergunta | Evidência a desenvolver | Limite |
|---|---|---|
| Abuso de interface | Origem do input, callers, privilégio necessário, validação | Código alcançável ≠ prova de invocação ou abuso |
| Tampering de integridade | Dados de comparação adquiridos independentemente | Coletor comprometido distorce resultados |
| Packing/obfuscação | Mudanças de representação e incerteza na estrutura recuperada | Obfuscação sozinha não prova malícia |
| Comportamento anti-análise | Condições associadas a execuções diferentes | Cobertura de observação pode ser limitada pelo ambiente |
| Mudança binária relevante à segurança | Diferenças semânticas e trust boundary afetada | Mudanças de compilador e layout podem dominar o diff |

---

## Ferramentas de Debugging

### Windows
- **Cheat Engine** — scanner de memória e debugger para jogos
- **x64dbg** — debugger open-source x86/x64
- **WinDbg** — debugger kernel/user-mode da Microsoft
- **ReClass.NET** — reconstrução de estruturas de memória
- **HyperDbg** — debugger baseado em hypervisor
- **VEH/HWBP tools** — breakpoints por hardware

### Especializados
- **dnSpy** — debugger/decompiler de assemblies .NET; útil para jogos Unity Mono
- **ILSpy** — decompilador .NET
- **frida** — instrumentação dinâmica cross-platform
- **CE Mono Helper** — debugging de jogos Unity/Mono

### Linux/Android/iOS
- **edb-debugger** — Linux
- **PINCE** — Linux game hacking
- **H5GG** — cheat engine para iOS
- **HWBP tools** — implementações de hardware breakpoint para Android

---

## Disassembly & Decompilação

### Multi-plataforma
- **IDA Pro** — padrão da indústria
- **Ghidra** — framework da NSA, open-source
- **Binary Ninja** — plataforma moderna de RE
- **Cutter** — GUI do Radare2
- **RetDec** — decompilador open-source

### Especializados
- **IL2CPP Dumper** — análise de jogos Unity IL2CPP
- **dnSpy / ILSpy** — jogos .NET/Unity Mono
- **jadx** — decompilador Android DEX
- **Recaf** — editor de bytecode Java

---

## Análise de Memória

### Scanners
- Cheat Engine: pattern scan, busca por valor
- ReClass.NET: reconstrução de estruturas
- Process Hacker / System Informer: análise de sistema

### Dump
- KsDumper: dump de processo via kernel
- PE-bear: análise de PE
- ImHex: hex editor para RE
- pe-sieve: detecção de hooks e código injetado

---

## Dynamic Binary Instrumentation (DBI)

### Frameworks
- **Frida** — cross-platform, muito usado em mobile
- **DynamoRIO** — manipulação de código em runtime
- **TinyInst** — instrumentação leve (Google)
- **QBDI** — QuarkslaB DBI

### Casos de uso
1. API hooking e tracing
2. Análise de cobertura de código
3. Criação de harness para fuzzing
4. Análise comportamental
5. Tracing de IOCTLs e callbacks de driver

### Limites importantes
- Trace é uma observação sob condições modificadas — não cobertura completa
- Overhead de runtime deve ser reportado
- Instruções não suportadas, código gerado e chamadas externas são limitações
- [DynamoRIO transparency docs](https://dynamorio.org/transparency.html)

---

## Análise de Jogos por Engine

### Unity (IL2CPP)
1. Localizar `GameAssembly.dll`
2. Usar IL2CPP Dumper para recuperar estruturas
3. Aplicar dnSpy para jogos Mono
4. Hook via frameworks Unity-específicos (frida-il2cpp-bridge, BepInEx)

### Unreal Engine
1. Identificar versão pelo SDK dump (Dumper-7, UEDumper)
2. Usar geradores de SDK
3. Analisar Blueprint bytecode
4. Hook UObject/UFunction

### Jogos Nativos
1. Análise PE padrão
2. Reconstrução de imports/exports
3. Pattern scanning por assinaturas
4. Análise de memória em runtime

### Workflow Inicial
```
1. Identificar proteções (packer, obfuscador, anti-cheat)
2. Determinar engine e versão
3. Coletar informações de símbolos se disponíveis
4. Mapear módulos chave, callbacks e trust boundaries
```

### Workflow Profundo
```
1. Localizar funcionalidade alvo
2. Traçar fluxo de execução
3. Documentar estruturas, artefatos de memória e relações
4. Correlacionar IOCTLs, callbacks e verificações em runtime
```

---

## Obfuscação — Taxonomia

### Mixed Boolean-Arithmetic (MBA)
- MBA linear: `x + y = (x ^ y) + 2*(x & y)`
- MBA polinomial: expressões de grau maior
- **Tools**: SSPAM, MBA-Blast, SiMBA, GAMBA
- **Comum em**: VMProtect, Themida, passes LLVM customizados

### Control Flow Flattening (CFF)
- Estilo OLLVM: blocos básicos roteados por dispatcher loop
- Recuperação: execução simbólica, pattern matching, passes de deobfuscação
- **Tools**: D-810 (IDA), de-ollvm scripts, SATURN

### Opaque Predicates
- Condições invariantes injetadas para confundir análise estática
- Baseados em teoria dos números ou aliasing de ponteiros
- **Detecção**: interpretação abstrata, SMT solvers (Z3)

### Virtualização (VMProtect / Themida / Code Virtualizer)
- VM com bytecode customizado e opcode set aleatório por build
- Loop: fetch → decode → execute via handler table
- **Abordagens de devirtualização**:
  - Trace-based: registrar execução de handlers, lift para IR
  - Pattern-based: identificar semântica do handler por estrutura
  - Simbólica: execução concólica pelo dispatch da VM
- **Tools**: VMPAttack, NoVmp (can1357), NoVmpy, vtil, Mergen

### Binary Lifting
- Levantar código de máquina para IR do compilador (LLVM IR, VEX)
- Permite passes de otimização para deobfuscação
- **Tools**: McSema, remill, RetDec, Binary Ninja MLIL/HLIL

---

## Anti-Debug Técnicas

### User-Mode
```
- IsDebuggerPresent / CheckRemoteDebuggerPresent
- NtQueryInformationProcess (DebugPort, DebugFlags, DebugObjectHandle)
- NtSetInformationThread (ThreadHideFromDebugger)
- PEB.BeingDebugged, PEB.NtGlobalFlag, heap flags
- INT 2D, INT 3 scanning, OutputDebugString
- Timing checks: rdtsc, QueryPerformanceCounter, GetTickCount64
- TLS callbacks para detecção precoce
- Exception-based: VEH chain inspection
- Verificação de processo pai (csrss.exe)
```

### Kernel-Mode
```
- KdDebuggerEnabled / KdDebuggerNotPresent
- Monitoramento de debug registers (DR0-DR7)
- KPROCESS.DebugPort zeroing
- NMI callbacks para detecção
- Detecção de hardware breakpoints via context inspection
```

### Bypass de Anti-Debug
- **ScyllaHide** — anti-anti-debug abrangente (x64dbg/IDA/standalone)
- **TitanHide** — hiding de debugger em kernel-mode
- **HyperHide** — bypass baseado em hypervisor
- **al-khaser** — coleção de técnicas para teste

---

## Ecosystem de Plugins

### IDA Pro (150+ plugins no README)
- **Decompiler**: HexRaysPyTools, HRDevHelper, d810 (MBA deobfuscation)
- **Tipos**: ClassInformer, RTTI parsers, auto_struct
- **Assinaturas**: FLIRT, Lumina, IDA Signature Database
- **Scripting**: IDAPython, LazyIDA
- **Anti-obfuscação**: D-810, de-ollvm, Patfinder
- **Games**: SDK loaders, structure importers, frinet (Frida tracer)

### Binary Ninja
- Sidekick, HLIL analysis scripts
- Custom architectures e loaders
- Análise headless para batch processing
- fosdickio/binary_ninja_mcp — MCP

### Ghidra
- GhidraScript (Java/Python)
- Type importers, signature matchers
- GhidraMCP (LaurieWired) — MCP
- GhidrAssist — assistência com LLM

### x64dbg
- **ScyllaHide** — anti-anti-debug
- Trace plugins, pattern scanners
- x64dbg MCP servers (AgentSmithers, bromoket)

---

## MCP Tools para RE

Ferramentas que expõem RE via Model Context Protocol para agentes AI:

| Ferramenta | MCP |
|---|---|
| IDA Pro | mrexodia/ida-pro-mcp, saileaxh/iida-mcp, MeroZemory/ida-multi-mcp |
| Ghidra | LaurieWired/GhidraMCP, jtang613/GhidrAssistMCP |
| Binary Ninja | fosdickio/binary_ninja_mcp, Invoke-RE/binja-lattice-mcp |
| Radare2 | dnakov/radare2-mcp |
| x64dbg | AgentSmithers/x64DbgMCPServer, bromoket/x64dbg_mcp |
| WinDbg | svnscha/mcp-windbg |
| GDB | signal-slot/mcp-gdb |
| Cheat Engine | Eruditi/CE-MCP-Plugin, beamstar/cheatengine-mcp-bridge |
| Binary Analysis | cycraft-corp/BinaryAnalysisMCPs |

---

## Binary Diffing

Útil para análise de patches e rastreamento de atualizações de anti-cheat:

- **BinDiff** (Google) — comparação estrutural baseada em grafos
- **Diaphora** — diff baseado em IDA; qualidade de matching requer validação
- **ghidriff** — diff baseado em Ghidra, scriptável via CLI
- **turbodiff** — plugin IDA leve

**Para game security**: rastrear atualizações de drivers anti-cheat entre versões, revisar mudanças de comportamento em builds fornecidos.

Preservar: hashes dos dois binários, configurações de análise, versão das ferramentas. Similaridade de scores são evidência candidata — corroborar mudança semântica antes de atribuir impacto de segurança.

---

## Fontes do Repositório

- README.md: índice principal de categorias e projetos
- `description/{owner}/{repo}/description_en.txt` — sumários gerados
- `archive/{owner}/{repo}.txt` — árvores de código capturadas

Para análise de kernel, usar skill `windows-kernel-security`.
Para modelos de engine, usar skill `game-engine-resources`.
Para conclusões consequentes, usar skill `game-security-research-rigor`.

> Fonte: [gmh5225/awesome-game-security](https://github.com/gmh5225/awesome-game-security) — skill `reverse-engineering-tools`. Content was rephrased for compliance with licensing restrictions.
