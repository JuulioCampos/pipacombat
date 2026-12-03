# Regra Geral: Sem Comentários Desnecessários

## Regra

**NÃO adicione comentários de código desnecessários que não agregam valor algum.**

Esta regra se aplica a TODO código que você escrever, modificar ou refatorar, em qualquer linguagem (C++, C#, Python, JavaScript, TypeScript, etc.).

## O que é um comentário desnecessário

Um comentário é desnecessário quando ele apenas repete, em palavras, o que o código já diz claramente por si só. Exemplos do que NÃO fazer:

```cpp
// Incrementa i
i++;

// Retorna o resultado
return result;

// Loop pelos itens
for (auto& item : items) { ... }

// Cria um novo jogador
Player* player = new Player();

// Verifica se é nulo
if (ptr == nullptr) { ... }

// Chama a função de render
Render();
```

Também são proibidos:

- Comentários "narrativos" que descrevem passo a passo o que o código está fazendo (ex.: `// Agora vamos configurar o menu`, `// Aqui começamos o loop principal`).
- Comentários redundantes de fim de bloco (ex.: `} // fim do if`, `} // end for`).
- Cabeçalhos decorativos vazios (ex.: `// ======= SECTION =======` sem propósito real).
- Comentários que apenas restatem o nome da função/variável.
- Comentários `TODO` / `FIXME` genéricos sem contexto ou motivo.
- Comentários que "avisam" alterações feitas por você (ex.: `// alterado por Kiro`, `// novo`, `// adicionado aqui`).

## O que é um comentário válido

Mantenha ou adicione comentários APENAS quando eles agregam informação que o código não consegue expressar sozinho. Exemplos aceitáveis:

- **Porquê**, não o **quê**: explicar a razão de uma decisão não-óbvia.
- Descrever restrições externas (ex.: layout de struct do jogo, offset fixo, ordem imposta pela API).
- Avisos sobre pegadinhas reais (ex.: `// não trocar a ordem: driver espera este alinhamento`).
- Referências a issues, specs, RFCs, endereços de memória, offsets, ou documentação externa.
- Documentação pública de API (Doxygen/JSDoc) em cabeçalhos expostos, quando o projeto já usa esse padrão.

## Comportamento esperado do Kiro

1. Ao escrever código novo: não adicione comentários "explicando o óbvio". Deixe o código falar.
2. Ao editar código existente: NÃO introduza comentários novos apenas para descrever a mudança.
3. Ao refatorar: se encontrar comentários claramente inúteis próximos à área que está mexendo, remova-os. Não mexa em comentários de outras áreas sem motivo.
4. Prefira nomes de variáveis, funções e constantes descritivos em vez de recorrer a comentários.
5. Se estiver em dúvida entre "comentar" ou "renomear/extrair função", prefira renomear/extrair.

## Regra rápida

> Se o comentário sumisse, o próximo dev perderia alguma informação que ele não conseguiria recuperar lendo o código? Se a resposta for **não**, o comentário não deve existir.
