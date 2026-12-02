"""Sim the Rest: read the score and the clock of the match running in Rocket League right now.

Run with the game's own Python (it has RLBot's library). Connects to the RLBot server the way RLBot's own
MatchManager does (no agent id: it watches the match, it is not a player), reads one game packet, prints it as one
line of JSON and disconnects. It sends nothing to the match.
"""
import json
import sys
import time


def out(data):
    print(json.dumps(data), flush=True)


def main():
    try:
        from rlbot import flat
        from rlbot.interface import RLBOT_SERVER_PORT, SocketRelay
    except Exception as e:  # noqa: BLE001
        out({"ok": False, "why": "rlbot", "error": str(e)})
        return

    port = RLBOT_SERVER_PORT
    try:  # the port the hub's RLBotServer was started on (as the game's start_match.py finds it)
        from rlbot.utils.gateway import find_server_process
        from rlbot.utils.os_detector import RLBOT_SERVER_NAME
        _proc, found = find_server_process(RLBOT_SERVER_NAME)
        if found:
            port = int(found)
    except Exception:  # noqa: BLE001
        pass

    relay = SocketRelay("", connection_timeout=4)
    got = {}

    def on_packet(packet):
        if packet.match_info.match_phase != flat.MatchPhase.Inactive and packet.teams:
            got["p"] = packet

    relay.packet_handlers.append(on_packet)
    try:
        relay.connect(wants_match_communications=False, wants_ball_predictions=False,
                      close_between_matches=True, rlbot_server_port=port)
    except Exception as e:  # noqa: BLE001
        out({"ok": False, "why": "connect", "error": str(e), "port": port})
        return

    # RLBotServer only sends game updates to a connection once it says it is ready, as RLBot's own MatchManager does.
    try:
        relay.send_msg(flat.InitComplete())
    except Exception as e:  # noqa: BLE001
        out({"ok": False, "why": "init", "error": str(e)})
        return

    deadline = time.time() + 5
    try:
        relay.socket.settimeout(2.5)
        while "p" not in got and time.time() < deadline:
            relay.handle_incoming_message(relay.read_message())
    except Exception as e:  # noqa: BLE001
        if "p" not in got:
            out({"ok": False, "why": "read", "error": str(e)})
            return
    finally:
        try:
            relay.disconnect()
        except Exception:  # noqa: BLE001
            try:
                relay.socket.close()
            except Exception:  # noqa: BLE001
                pass

    p = got.get("p")
    if p is None:
        out({"ok": False, "why": "nopacket"})
        return
    mi = p.match_info
    phase = mi.match_phase
    phase_name = next((n for n in ("Inactive", "Countdown", "Kickoff", "Active", "GoalScored", "Replay", "Paused", "Ended")
                       if hasattr(flat.MatchPhase, n) and getattr(flat.MatchPhase, n) == phase), str(phase))
    scores = {int(t.team_index): int(t.score) for t in p.teams}
    humans = [{"team": int(pl.team), "name": pl.name} for pl in p.players if not pl.is_bot]
    # Everyone's scoreboard so far, so what was really played keeps its goals, assists, saves and shots.
    players = []
    for pl in p.players:
        si = pl.score_info
        players.append({"name": pl.name, "team": int(pl.team), "bot": bool(pl.is_bot),
                        "goals": int(si.goals), "assists": int(si.assists), "saves": int(si.saves),
                        "shots": int(si.shots), "score": int(si.score), "demos": int(si.demolitions)})
    out({
        "ok": True,
        "phase": phase_name,
        "secondsLeft": float(mi.game_time_remaining),
        "overtime": bool(mi.is_overtime),
        "unlimited": bool(mi.is_unlimited_time),
        "blue": scores.get(0, 0),
        "orange": scores.get(1, 0),
        "humans": humans,
        "players": players,
        "port": port,
    })


if __name__ == "__main__":
    main()
    sys.exit(0)
