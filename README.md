<img src="assets/icon.svg" width="96" height="96" alt="">

# YouTube Lite

Um app leve de YouTube para o Dock do macOS, feito em Rust com [Tauri v2](https://tauri.app). Usa o WebKit do
próprio sistema (o mesmo do Safari), então pesa ~3 MB, não depende do Chrome e não desloga sozinho.

> Projeto pessoal, sem fins lucrativos. Não é afiliado, endossado ou patrocinado pelo Google ou pelo YouTube.
> YouTube é marca registrada do Google LLC.

## Recursos

- Janela própria no Dock, com a sessão do YouTube guardada só para o app.
- Lembra o tamanho e a posição da janela (inclusive em mais de um monitor).
- **Modo player flutuante (PiP)**: a janela vira um player pequeno, por cima de tudo e em todos os Spaces,
  que pode ser arrastado para qualquer monitor.
- Menu **Navegar** com atalhos de navegação.

## Instalar

**[⬇ Baixar YouTube Lite para macOS](https://github.com/bashcodesdev/youtube-lite/releases/latest/download/YouTube-Lite.dmg)**
(Apple Silicon: M1 ou mais novo; macOS 12 ou mais novo)

Abra o `.dmg` e arraste o **YouTube Lite** para **Aplicativos**. Versões anteriores ficam em
[Releases](https://github.com/bashcodesdev/youtube-lite/releases).

O app ainda não é notarizado pela Apple. Na primeira vez, se o macOS disser que não pode verificar o app:
**Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim**. Ou, no Terminal:

```sh
xattr -cr "/Applications/YouTube Lite.app"
```

## Modo player flutuante (PiP)

Entre de qualquer um destes jeitos, com um vídeo aberto:

- o botão de player flutuante ao lado do **Salvar**, embaixo do vídeo;
- **⌘⇧P**;
- menu **Navegar → Mini player**.

No player flutuante, passe o mouse por cima para ver os controles:

- **barra de cima**: arraste para mover (para qualquer monitor); clique duas vezes para voltar à janela;
- **⤢** volta para a janela, no tamanho e na posição de antes; **✕** pausa e volta;
- **embaixo**: progresso (clique para avançar ou voltar), anterior, tocar/pausar e próximo;
- redimensione pelas bordas (sempre em 16:9). A posição e o tamanho ficam salvos para a próxima vez.

**⌘⇧P** ou **⌘W** também voltam para a janela normal. O PiP nativo do macOS continua em **⌥⌘P**.

## Atalhos

| Atalho | Ação |
|---|---|
| ⌘⇧P | Entrar ou sair do player flutuante |
| ⌥⌘P | PiP nativo do macOS |
| ⌘⇧H | Início |
| ⌘[ / ⌘] | Voltar / Avançar |
| ⌘R | Recarregar |

## Desenvolvimento

Requer Rust e Node.

```sh
npm install
npm run dev        # roda em modo desenvolvimento
npm run build      # gera .app e .dmg em src-tauri/target/release/bundle/
npm run icons      # regenera os ícones a partir de assets/icon.png
```

| Caminho | O que é |
|---|---|
| `src-tauri/src/lib.rs` | Janela, menu, user-agent do Safari e estado da janela |
| `src-tauri/src/mini.rs` | Player flutuante: a janela vira mini player (AppKit via `objc2`) |
| `src-tauri/src/page.js` | Script injetado na página: modo "só o vídeo", controles e botão ao lado do Salvar |
| `src-tauri/capabilities/youtube.json` | Os únicos comandos que a página do YouTube pode chamar |

Em builds de depuração, `YTLITE_URL` abre num endereço e `YTLITE_MINI_AFTER=<s>` entra no player flutuante
sozinho, para testes.
