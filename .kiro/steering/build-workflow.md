# Fluxo de Build

Após qualquer alteração em código C++ (`.h`, `.cpp`) do projeto, **sempre** compilar usando o script `build_release - Copia.bat` na raiz do workspace.

## Como rodar

O `.bat` tem `pause` no final. Como o PowerShell não aceita `<` como redirecionador, a redireção precisa ficar **dentro** dos argumentos do `cmd`:

```powershell
cmd /c '"build_release - Copia.bat" < nul'
```

Nunca invocar `msbuild.exe` direto — sempre passar pelo `.bat` para garantir que:

1. As mesmas flags de release sejam usadas (`RuntimeTypeInfo=false`, `DebugInformationFormat=None`, etc.).
2. O executável final seja copiado para `Deadstar.exe` na raiz.

## Quando não compilar

- Edições em arquivos de doc (`.md`), config (`.json`, `.kiro/**`) ou steering.
- Edições que o usuário explicitamente pediu para *não* compilar.
