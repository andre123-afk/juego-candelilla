(() => {
  const lobby = document.getElementById("lobby");
  const statusText = document.getElementById("status");
  const gameContainer = document.getElementById("game-container");
  const fireButton = document.getElementById("choose-fire");
  const waterButton = document.getElementById("choose-water");
  const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  const socketUrl = isLocal ? window.location.origin : window.GAME_SERVER_URL;
  const socket = socketUrl ? io(socketUrl) : io({ autoConnect: false });
  let game = null;
  let ownCharacter = null;
  let gameStarted = false;
  let lobbyFull = false;

  fireButton.addEventListener("click", () => socket.emit("elegir_personaje", "fuego"));
  waterButton.addEventListener("click", () => socket.emit("elegir_personaje", "agua"));

  socket.on("connect", () => {
    lobbyFull = false;
    statusText.textContent = "Conectado. Esperando jugadores...";
  });

  socket.on("disconnect", () => {
    if (lobbyFull) return;
    if (game) {
      game.destroy(true);
      game = null;
      gameStarted = false;
      ownCharacter = null;
      gameContainer.style.display = "none";
      lobby.style.display = "flex";
    }
    statusText.textContent = "Se perdió la conexión. Intentando reconectar...";
  });

  socket.on("connect_error", (error) => {
    console.error("No se pudo conectar con el servidor Socket.io:", error);
    statusText.textContent = "No se pudo conectar al servidor. Revisa la URL de Render.";
  });

  socket.on("estado_lobby", (state) => {
    ownCharacter = state.miPersonaje || ownCharacter;
    fireButton.disabled = gameStarted || Boolean(ownCharacter) || state.ocupados.fuego;
    waterButton.disabled = gameStarted || Boolean(ownCharacter) || state.ocupados.agua;

    if (gameStarted) return;
    if (ownCharacter) {
      statusText.textContent = `Elegiste ${ownCharacter}. Esperando a tu compañero... (${state.jugadores}/2)`;
    } else {
      statusText.textContent = `Elige un personaje. Jugadores conectados: ${state.jugadores}/2`;
    }
  });

  socket.on("error_lobby", (message) => {
    statusText.textContent = message;
  });

  socket.on("lobby_lleno", () => {
    lobbyFull = true;
    statusText.textContent = "La partida está llena. Intenta de nuevo más tarde.";
    fireButton.disabled = true;
    waterButton.disabled = true;
  });

  if (!socketUrl) {
    statusText.textContent = "Falta configurar la URL del servidor en public/config.js.";
    fireButton.disabled = true;
    waterButton.disabled = true;
  }

  socket.on("iniciar_juego", (players) => {
    ownCharacter = players.personaje;
    gameStarted = true;
    lobby.style.display = "none";
    gameContainer.style.display = "flex";
    statusText.textContent = `¡A jugar! Eres ${ownCharacter}.`;
    startGame(ownCharacter);
  });

  socket.on("posicion_companero", (position) => {
    if (game && game.scene.isActive("LevelScene")) {
      game.events.emit("posicion_companero", position);
    }
  });

  socket.on("companero_desconectado", () => {
    if (game) {
      game.destroy(true);
      game = null;
    }
    gameStarted = false;
    gameContainer.style.display = "none";
    lobby.style.display = "flex";
    statusText.textContent = "Tu compañero se desconectó. Esperando a otro jugador...";
    fireButton.disabled = Boolean(ownCharacter);
    waterButton.disabled = Boolean(ownCharacter);
  });

  function startGame(character) {
    if (game) game.destroy(true);

    class LevelScene extends Phaser.Scene {
      constructor() {
        super("LevelScene");
        this.remoteTarget = { x: character === "fuego" ? 820 : 140, y: 465 };
        this.lastSentAt = 0;
      }

      create() {
        this.input.addPointer(2);
        this.physics.world.setBounds(0, 0, 960, 540);
        this.cameras.main.setBounds(0, 0, 960, 540);
        this.cameras.main.setBackgroundColor("#172554");

        this.add.rectangle(480, 270, 960, 540, 0x172554);
        this.add.rectangle(480, 80, 960, 160, 0x1e3a8a, 0.3);

        const platforms = this.physics.add.staticGroup();
        this.addPlatform(platforms, 150, 520, 300, 40);
        this.addPlatform(platforms, 810, 520, 300, 40);
        this.addPlatform(platforms, 300, 455, 100, 20);
        this.addPlatform(platforms, 660, 455, 100, 20);
        this.addPlatform(platforms, 480, 425, 170, 24);

        this.add.rectangle(350, 518, 100, 36, 0x38bdf8).setStrokeStyle(2, 0x7dd3fc);
        this.add.rectangle(610, 518, 100, 36, 0xef4444).setStrokeStyle(2, 0xfca5a5);
        this.add.text(350, 490, "AGUA", { fontSize: "13px", color: "#e0f2fe", fontStyle: "bold" }).setOrigin(0.5);
        this.add.text(610, 490, "LAVA", { fontSize: "13px", color: "#fee2e2", fontStyle: "bold" }).setOrigin(0.5);

        this.makeDoor(70, 470, 0xf87171, "META");
        this.makeDoor(890, 470, 0x60a5fa, "META");
        this.add.text(480, 26, "Llega a la puerta del otro lado", {
          fontSize: "19px",
          color: "#f8fafc",
          fontStyle: "bold",
        }).setOrigin(0.5);

        const spawnX = character === "fuego" ? 120 : 840;
        this.player = this.add.rectangle(spawnX, 465, 32, 42, character === "fuego" ? 0xef4444 : 0x3b82f6);
        this.physics.add.existing(this.player);
        this.player.body.setCollideWorldBounds(true);
        this.player.body.setGravityY(900);
        this.player.body.setMaxVelocity(260, 700);
        this.physics.add.collider(this.player, platforms);

        this.remotePlayer = this.add.rectangle(
          character === "fuego" ? 840 : 120,
          465,
          32,
          42,
          character === "fuego" ? 0x3b82f6 : 0xef4444
        ).setAlpha(0.9);
        this.remoteName = this.add.text(this.remotePlayer.x, this.remotePlayer.y - 35, character === "fuego" ? "AGUA" : "FUEGO", {
          fontSize: "12px",
          color: "#ffffff",
          fontStyle: "bold",
        }).setOrigin(0.5);

        const waterZone = this.add.zone(350, 518, 100, 36);
        const lavaZone = this.add.zone(610, 518, 100, 36);
        const goalZone = this.add.zone(character === "fuego" ? 890 : 70, 470, 50, 80);
        for (const zone of [waterZone, lavaZone, goalZone]) {
          this.physics.add.existing(zone);
          zone.body.setAllowGravity(false);
          zone.body.setImmovable(true);
        }

        this.physics.add.overlap(this.player, waterZone, () => {
          if (character === "fuego") this.resetPlayer("El agua reinició a Fuego");
        });
        this.physics.add.overlap(this.player, lavaZone, () => {
          if (character === "agua") this.resetPlayer("La lava reinició a Agua");
        });
        this.won = false;
        this.physics.add.overlap(this.player, goalZone, () => {
          if (!this.won) {
            this.won = true;
            this.add.text(480, 70, "¡Meta alcanzada!", {
              fontSize: "24px",
              color: "#fde68a",
              fontStyle: "bold",
              backgroundColor: "#111827",
              padding: { x: 10, y: 6 },
            }).setOrigin(0.5).setDepth(10);
          }
        });

        this.cursors = this.input.keyboard.createCursorKeys();
        this.keys = this.input.keyboard.addKeys("A,D,W,SPACE");
        this.createTouchControls();
        this.events.on("posicion_companero", (position) => {
          this.remoteTarget.x = position.x;
          this.remoteTarget.y = position.y;
        });
      }

      addPlatform(group, x, y, width, height) {
        const platform = this.add.rectangle(x, y, width, height, 0x64748b);
        this.physics.add.existing(platform, true);
        group.add(platform);
        platform.setStrokeStyle(2, 0x94a3b8);
      }

      makeDoor(x, y, color, label) {
        this.add.rectangle(x, y, 42, 64, color, 0.35).setStrokeStyle(4, color);
        this.add.text(x, y + 42, label, { fontSize: "11px", color: "#f8fafc", fontStyle: "bold" }).setOrigin(0.5);
      }

      resetPlayer(message) {
        this.player.body.reset(character === "fuego" ? 120 : 840, 465);
        this.player.body.setVelocity(0, 0);
        statusText.textContent = message;
      }

      createTouchControls() {
        this.leftHeld = new Set();
        this.rightHeld = new Set();
        this.jumpHeld = new Set();
        const controls = [
          { x: 68, label: "◀", set: this.leftHeld },
          { x: 158, label: "▶", set: this.rightHeld },
          { x: 890, label: "▲", set: this.jumpHeld },
        ];

        for (const control of controls) {
          const button = this.add.circle(control.x, 470, 36, 0x0f172a, 0.72)
            .setStrokeStyle(2, 0xcbd5e1, 0.8)
            .setScrollFactor(0)
            .setDepth(20)
            .setInteractive();
          this.add.text(control.x, 470, control.label, {
            fontSize: "27px",
            color: "#ffffff",
            fontStyle: "bold",
          }).setOrigin(0.5).setScrollFactor(0).setDepth(21);

          button.on("pointerdown", (pointer) => control.set.add(pointer.id));
          button.on("pointerup", (pointer) => control.set.delete(pointer.id));
          button.on("pointerupoutside", (pointer) => control.set.delete(pointer.id));
        }

        this.input.on("pointerup", (pointer) => {
          this.leftHeld.delete(pointer.id);
          this.rightHeld.delete(pointer.id);
          this.jumpHeld.delete(pointer.id);
        });
      }

      update(time) {
        const body = this.player.body;
        const left = this.cursors.left.isDown || this.keys.A.isDown || this.leftHeld.size > 0;
        const right = this.cursors.right.isDown || this.keys.D.isDown || this.rightHeld.size > 0;
        const jump = this.cursors.up.isDown || this.keys.W.isDown || this.keys.SPACE.isDown || this.jumpHeld.size > 0;

        if (left === right) body.setVelocityX(0);
        else body.setVelocityX(left ? -220 : 220);
        if (jump && body.blocked.down) body.setVelocityY(-430);

        if (time - this.lastSentAt >= 50) {
          socket.emit("posicion_jugador", { x: this.player.x, y: this.player.y });
          this.lastSentAt = time;
        }

        this.remotePlayer.x = Phaser.Math.Linear(this.remotePlayer.x, this.remoteTarget.x, 0.35);
        this.remotePlayer.y = Phaser.Math.Linear(this.remotePlayer.y, this.remoteTarget.y, 0.35);
        this.remoteName.setPosition(this.remotePlayer.x, this.remotePlayer.y - 35);
      }
    }

    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: "game-container",
      width: 960,
      height: 540,
      backgroundColor: "#172554",
      physics: { default: "arcade", arcade: { debug: false } },
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      scene: [LevelScene],
    });
  }
})();
